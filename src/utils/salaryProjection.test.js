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
