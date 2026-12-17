import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';

let server;
let salary;

before(async () => {
  server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true },
    plugins: [{
      name: 'salary-test-helpers',
      resolveId(source, importer) {
        if (source === './helpers' && importer?.includes('salaryProjection.js')) return '\0salary-test-helpers';
      },
      load(id) {
        if (id === '\0salary-test-helpers') {
          return `
            export const monthsLowercase = ['january','february','march','april','may','june','july','august','september','october','november','december'];
            export const monthsPT = monthsLowercase;
            export const formatCurrency = (value) => String(value);
          `;
        }
      }
    }]
  });
  salary = await server.ssrLoadModule('/src/utils/salaryProjection.js');
});

after(async () => {
  await server?.close();
});

test('INSS é progressivo e limitado ao teto', () => {
  const { taxTables } = salary.buildSalaryProjection({}, 2026);
  assert.equal(salary.calculateInss(1621, taxTables.inss), 121.58);
  assert.equal(salary.calculateInss(5238.06, taxTables.inss), 534.84);
  assert.equal(salary.calculateInss(100000, taxTables.inss), salary.calculateInss(8475.55, taxTables.inss));
});

test('IRRF segue exemplos da Receita e limites de redução', () => {
  const { taxTables } = salary.buildSalaryProjection({}, 2026);
  assert.equal(salary.calculateIrrf(4000, 373.41, 0, taxTables).tax, 0);
  assert.equal(salary.calculateIrrf(5000, 509.60, 0, taxTables).tax, 0);
  assert.equal(salary.calculateIrrf(5000.01, 509.60, 0, taxTables).tax, 0);
  assert.equal(salary.calculateIrrf(6000, 649.60, 0, taxTables).tax, 382.88);
  assert.equal(salary.calculateIrrf(7350, 0, 0, taxTables).tax, 945.54);
  assert.equal(salary.calculateIrrf(7350.01, 0, 0, taxTables).tax, 945.54);
  assert.equal(salary.calculateIrrf(7607.20, 0, 0, taxTables).tax, 1016.27);
  assert.equal(salary.calculateIrrf(5238.06, 534.84, 0, taxTables).tax, 85.25);
  assert.ok(salary.calculateIrrf(6000, 649.60, 3, taxTables).tax < 382.88);
});

test('referência da planilha e tabela futura estimada', () => {
  const config = salary.createDefaultSalaryConfig();
  Object.assign(config, {
    baseSalary: '4863,11', monthlyHours: '200', hoursPerDay: '7,3333333333',
    mealAllowanceJanToMar: '900', mealAllowanceAprToDec: '1006'
  });
  for (const month of Object.values(config.monthlyOverrides)) month.transportDays = '0';
  const result = salary.buildSalaryProjection(config, 2027);
  assert.equal(result.tableYear, 2026);
  assert.equal(result.isEstimated, true);
  assert.equal(result.months[0].regularSalary, 4863.11);
  assert.equal(result.months[0].irrf, 0);
  assert.equal(result.months[2].regularSalary, 5238.06);
  assert.equal(result.months[2].irrf, 85.25);
  assert.equal(result.months[2].fgts, 419.04);
  assert.equal(result.months[2].netPayroll, 4437.97);
});

test('horas extras integram bases e 13º é tributado na segunda parcela', () => {
  const config = salary.createDefaultSalaryConfig();
  config.monthlyOverrides.january.extra50Hours = '10';
  const result = salary.buildSalaryProjection(config, 2026);
  const january = result.months[0];
  assert.ok(january.inssSalary > salary.calculateInss(january.regularSalary, result.taxTables.inss));
  assert.equal(january.fgts, Math.round((january.regularSalary + january.extra50Amount) * 8) / 100);
  assert.equal(result.months[10].inssThirteenth, 0);
  assert.equal(result.months[11].inssThirteenth, salary.calculateInss(result.months[11].monthSalary, result.taxTables.inss));
  assert.ok(result.months[11].irrfThirteenth > 0);
});

test('férias não cadastradas não começam em janeiro e adiantamento anterior não é recebido novamente', () => {
  const config = salary.createDefaultSalaryConfig();
  config.vacationPeriods = [{ ...salary.createEmptyVacationPeriod(), totalDays: '14' }];
  assert.equal(salary.buildSalaryProjection(config, 2026).months[0].vacationDays, 0);
  config.vacationPeriods[0].startMonthIndex = '6';
  config.monthlyOverrides.july.priorVacationAdvance = '1000';
  const july = salary.buildSalaryProjection(config, 2026).months[6];
  assert.equal(july.vacationDays, 14);
  assert.equal(july.vacationAdvance, 1000);
  assert.equal(july.totalReceived, july.netPayroll);
  assert.equal(Math.round((july.inssSalary + july.inssVacation) * 100) / 100, salary.calculateInss(
    july.regularSalary + july.vacationAmount + july.vacationThird + july.vacationExtraAmount,
    salary.buildSalaryProjection(config, 2026).taxTables.inss
  ));
});

test('salários são pagos no mês seguinte e 13º líquido em novembro e dezembro', () => {
  const config = salary.createDefaultSalaryConfig();
  const projection = salary.buildSalaryProjection(config, 2027);
  const payments = salary.buildSalaryPayments(config, 2027, projection);
  const find = (suffix) => payments.find((payment) => payment.id.endsWith(suffix));
  assert.deepEqual([find('salary-january').year, find('salary-january').monthKey, find('salary-january').day], [2027, 'february', '5']);
  assert.deepEqual([find('salary-december').year, find('salary-december').monthKey, find('salary-december').day], [2028, 'january', '5']);
  const november = find('thirteenth-november');
  const december = find('thirteenth-december');
  assert.deepEqual([november.monthKey, november.day, november.credit], ['november', '30', projection.months[10].thirteenthAmount]);
  assert.equal(december.day, '30');
  assert.equal(december.credit, Math.round((projection.months[11].thirteenthAmount - projection.months[11].inssThirteenth - projection.months[11].irrfThirteenth) * 100) / 100);
  assert.equal(find('salary-december').credit, Math.round((projection.months[11].netPayroll - december.credit) * 100) / 100);
});

test('férias são pagas três dias antes e períodos abrangendo meses geram um único pagamento', () => {
  const config = salary.createDefaultSalaryConfig();
  config.vacationPeriods = [
    { ...salary.createEmptyVacationPeriod(), id: 'a', startMonthIndex: '0', startDay: '2', totalDays: '14' },
    { ...salary.createEmptyVacationPeriod(), id: 'b', startMonthIndex: '5', startDay: '25', totalDays: '14' }
  ];
  const projection = salary.buildSalaryProjection(config, 2027);
  const payments = salary.buildSalaryPayments(config, 2027, projection);
  const january = payments.find((payment) => payment.id.endsWith('vacation-a'));
  const june = payments.find((payment) => payment.id.endsWith('vacation-b'));
  assert.deepEqual([january.year, january.monthKey, january.day], [2026, 'december', '30']);
  assert.deepEqual([june.year, june.monthKey, june.day], [2027, 'june', '22']);
  assert.equal(june.credit, Math.round((projection.months[5].vacationAdvance + projection.months[6].vacationAdvance) * 100) / 100);
  assert.equal(payments.filter((payment) => payment.description === 'Férias').length, 2);
  config.monthlyOverrides.january.priorVacationAdvance = '1000';
  const revised = salary.buildSalaryPayments(config, 2027, salary.buildSalaryProjection(config, 2027));
  assert.equal(revised.some((payment) => payment.id.endsWith('vacation-a')), false);
});

test('reaplicação remove apenas lançamentos da projeção de origem, inclusive os antigos', () => {
  const config = salary.createDefaultSalaryConfig();
  const projection = salary.buildSalaryProjection(config, 2027);
  const payments = salary.buildSalaryPayments(config, 2027, projection);
  const existing = { transactions: [
    { id: 'salary-2027-february', isSalaryProjection: true, credit: 1 },
    { id: 'other', credit: 12 },
    { id: 'another-year', isSalaryProjection: true, salaryProjectionYear: 2026, credit: 20 }
  ] };
  const first = salary.mergeSalaryPayments(existing, payments, 2027, 2027, 'february');
  const second = salary.mergeSalaryPayments({ transactions: first }, payments, 2027, 2027, 'february');
  assert.deepEqual(first, second);
  assert.deepEqual(first.map((item) => item.id).sort(), ['another-year', 'other', 'salary-projection-2027-salary-january']);
  assert.equal(first.find((item) => item.id === 'salary-projection-2027-salary-january').credit, projection.months[0].netPayroll);
});

test('datas inválidas e férias terminando no ano seguinte impedem lançamentos', () => {
  const config = salary.createDefaultSalaryConfig();
  config.vacationPeriods = [{ ...salary.createEmptyVacationPeriod(), startMonthIndex: '1', startDay: '30', totalDays: '2' }];
  assert.throws(() => salary.buildSalaryPayments(config, 2027, salary.buildSalaryProjection(config, 2027)), /data válida/);
  Object.assign(config.vacationPeriods[0], { startMonthIndex: '11', startDay: '30', totalDays: '5' });
  assert.throws(() => salary.buildSalaryPayments(config, 2027, salary.buildSalaryProjection(config, 2027)), /ano seguinte/);
});

test('dia de salário inexistente usa o último dia, inclusive em ano bissexto', () => {
  const config = salary.createDefaultSalaryConfig();
  config.launchDay = '31';
  for (const [year, lastDay] of [[2027, '28'], [2028, '29']]) {
    const payments = salary.buildSalaryPayments(config, year, salary.buildSalaryProjection(config, year));
    assert.equal(payments.find((payment) => payment.id.endsWith('salary-january')).day, lastDay);
  }
});

test('pagamentos de férias distintos preservam o total, inclusive com abono', () => {
  const config = salary.createDefaultSalaryConfig();
  config.vacationPeriods = [
    { ...salary.createEmptyVacationPeriod(), id: 'a', startMonthIndex: '6', startDay: '1', totalDays: '5', abonoDays: '10' },
    { ...salary.createEmptyVacationPeriod(), id: 'b', startMonthIndex: '6', startDay: '20', totalDays: '5' }
  ];
  const projection = salary.buildSalaryProjection(config, 2027);
  const payments = salary.buildSalaryPayments(config, 2027, projection);
  const first = payments.find((payment) => payment.id.endsWith('vacation-a'));
  const second = payments.find((payment) => payment.id.endsWith('vacation-b'));
  assert.ok(first.credit > second.credit);
  assert.equal(Math.round((first.credit + second.credit) * 100) / 100, projection.months[6].vacationAdvance);
});

test('atualiza saldos posteriores sem excluir outras transações ou projeções', () => {
  const config = salary.createDefaultSalaryConfig();
  const projection = salary.buildSalaryProjection(config, 2027);
  const payments = salary.buildSalaryPayments(config, 2027, projection);
  const yearData = {
    january: { initialBalance: '100.00', finalBalance: '150.00', transactions: [{ id: 'existing', credit: 50 }] },
    february: { initialBalance: '150.00', finalBalance: '140.00', transactions: [{ id: 'expense', debit: 10 }] },
    march: { initialBalance: '140.00', transactions: [{ id: 'other-year', salaryProjectionYear: 2026, isSalaryProjection: true, credit: 20 }] }
  };
  const updates = salary.prepareSalaryYearUpdates(yearData, payments, 2027, 2027);
  assert.equal(updates.january, undefined);
  assert.equal(updates.february.initialBalance, '150.00');
  assert.ok(updates.february.transactions.some((item) => item.id === 'expense'));
  assert.equal(updates.march.initialBalance, updates.february.finalBalance);
  assert.ok(updates.march.transactions.some((item) => item.id === 'other-year'));
  const nextData = { ...yearData, ...updates };
  assert.deepEqual(salary.prepareSalaryYearUpdates(nextData, payments, 2027, 2027), {});
});
