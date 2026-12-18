import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, ref, set, update } from 'firebase/database';
import { Navigation, Card, InputField, SelectField } from '../components';
import { database } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { useYear } from '../contexts/YearContext';
import { monthsLowercase, monthsPT } from '../utils/helpers';
import {
  buildSalaryProjection,
  buildSalaryPayments,
  createDefaultSalaryConfig,
  createEmptyVacationPeriod,
  mergeSalaryConfig,
  prepareSalaryYearUpdates
} from '../utils/salaryProjection';

export default function SalaryCalculator() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { selectedYear } = useYear();

  const [config, setConfig] = useState(createDefaultSalaryConfig());
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const monthOptions = monthsPT.map((month, index) => ({
    label: month,
    value: String(index)
  }));

  const planningPath = (userId, year) => `users/${userId}/salaryPlanning/${year}`;

  useEffect(() => {
    let isActive = true;

    async function loadPlanning() {
      if (!user || !selectedYear) {
        if (isActive) {
          setConfig(createDefaultSalaryConfig());
          setIsLoading(false);
        }
        return;
      }

      setIsLoading(true);

      try {
        const planningRef = ref(database, planningPath(user.uid, selectedYear));
        const snapshot = await get(planningRef);
        const saved = snapshot.val();

        if (isActive) {
          setConfig(mergeSalaryConfig(saved?.config || {}));
          setStatusMessage('');
        }
      } catch (error) {
        console.error('Erro ao carregar planejamento salarial:', error);
        if (isActive) {
          setConfig(createDefaultSalaryConfig());
          setStatusMessage('Não foi possível carregar o planejamento salvo deste ano.');
        }
      } finally {
        if (isActive) {
          setIsLoading(false);
        }
      }
    }

    loadPlanning();

    return () => {
      isActive = false;
    };
  }, [selectedYear, user]);

  const projection = buildSalaryProjection(config, Number(selectedYear || new Date().getFullYear()));
  let scheduledPayments = [];
  let scheduleError = '';
  try {
    scheduledPayments = buildSalaryPayments(config, Number(selectedYear || new Date().getFullYear()), projection);
  } catch (error) {
    scheduleError = error.message;
  }

  const updateField = (field, value) => {
    setConfig((current) => ({
      ...current,
      [field]: value
    }));
  };

  const updateMonthlyOverride = (monthKey, field, value) => {
    setConfig((current) => ({
      ...current,
      monthlyOverrides: {
        ...current.monthlyOverrides,
        [monthKey]: {
          ...current.monthlyOverrides[monthKey],
          [field]: value
        }
      }
    }));
  };

  const updateVacationPeriod = (periodId, field, value) => {
    setConfig((current) => ({
      ...current,
      vacationPeriods: current.vacationPeriods.map((period) => (
        period.id === periodId
          ? { ...period, [field]: value }
          : period
      ))
    }));
  };

  const addVacationPeriod = () => {
    setConfig((current) => ({
      ...current,
      vacationPeriods: [...current.vacationPeriods, createEmptyVacationPeriod()]
    }));
  };

  const removeVacationPeriod = (periodId) => {
    setConfig((current) => ({
      ...current,
      vacationPeriods: current.vacationPeriods.filter((period) => period.id !== periodId)
    }));
  };

  const planningData = (extra = {}) => ({
    config,
    summary: {
      totalNetPayroll: projection.summary.totalNetPayroll,
      totalReceived: projection.summary.totalReceived,
      totalFgts: projection.summary.totalFgts,
      totalThirteenth: projection.summary.totalThirteenth,
      totalVacation: projection.summary.totalVacation
    },
    months: projection.months.map((month) => ({
      monthKey: month.monthKey,
      monthLabel: month.monthLabel,
      workedDays: month.workedDays,
      vacationDays: month.vacationDays,
      netPayroll: month.netPayroll,
      totalReceived: month.totalReceived,
      launchAmount: month.launchAmount
    })),
    updatedAt: new Date().toISOString(),
    ...extra
  });

  const persistPlanning = async () => {
    if (!user || !selectedYear) return;
    await set(ref(database, planningPath(user.uid, selectedYear)), planningData());
  };

  const handleSavePlanning = async () => {
    if (!user || !selectedYear) {
      setStatusMessage('Faça login e selecione um ano antes de salvar o planejamento.');
      return;
    }
    if (scheduleError) {
      setStatusMessage(`Não foi possível salvar o planejamento: ${scheduleError}`);
      return;
    }

    setIsSaving(true);
    setStatusMessage('');

    try {
      await persistPlanning();
      setStatusMessage('Planejamento salarial salvo com sucesso.');
    } catch (error) {
      console.error('Erro ao salvar planejamento salarial:', error);
      setStatusMessage('Não foi possível salvar o planejamento salarial.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleApplyToMonths = async () => {
    if (!user || !selectedYear) {
      setStatusMessage('Faça login e selecione um ano antes de lançar salários.');
      return;
    }

    setIsApplying(true);
    setStatusMessage('');

    try {
      const sourceYear = Number(selectedYear);
      const payments = buildSalaryPayments(config, sourceYear, projection);
      const years = [sourceYear - 1, sourceYear, sourceYear + 1];
      const snapshots = await Promise.all(years.map((year) => get(ref(database, `users/${user.uid}/${year}`))));
      const updates = {};

      for (const [yearIndex, year] of years.entries()) {
        const yearData = snapshots[yearIndex].val() || {};
        const monthUpdates = prepareSalaryYearUpdates(yearData, payments, sourceYear, year);
        for (const [monthKey, monthData] of Object.entries(monthUpdates)) {
          updates[`${year}/${monthKey}`] = monthData;
        }
      }

      updates[`salaryPlanning/${selectedYear}`] = planningData({ appliedAt: new Date().toISOString() });
      await update(ref(database, `users/${user.uid}`), updates);
      setStatusMessage('Lançamentos atualizados nas datas de pagamento, inclusive nos anos vizinhos quando necessário.');
    } catch (error) {
      console.error('Erro ao lançar salários nos meses:', error);
      setStatusMessage(`Não foi possível aplicar os lançamentos: ${error.message}`);
    } finally {
      setIsApplying(false);
    }
  };

  const renderBaseFieldGrid = () => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
      <InputField
        label="Nome do colaborador"
        id="employeeName"
        value={config.employeeName}
        onChange={(event) => updateField('employeeName', event.target.value)}
        icon="badge"
      />
      <InputField
        label="Salário base inicial (R$)"
        id="baseSalary"
        value={config.baseSalary}
        onChange={(event) => updateField('baseSalary', event.target.value)}
        icon="attach_money"
      />
      <InputField
        label="Horas mensais"
        id="monthlyHours"
        value={config.monthlyHours}
        onChange={(event) => updateField('monthlyHours', event.target.value)}
        icon="schedule"
      />
      <InputField
        label="Horas por dia"
        id="hoursPerDay"
        value={config.hoursPerDay}
        onChange={(event) => updateField('hoursPerDay', event.target.value)}
        icon="timelapse"
      />
      <InputField
        label="% reajuste salarial"
        id="raisePercent"
        value={config.raisePercent}
        onChange={(event) => updateField('raisePercent', event.target.value)}
        icon="trending_up"
      />
      <SelectField
        label="Mês do reajuste"
        id="raiseMonthIndex"
        value={config.raiseMonthIndex}
        onChange={(event) => updateField('raiseMonthIndex', event.target.value)}
        options={monthOptions}
      />
      <InputField
        label="VA Jan-Mar (R$)"
        id="mealAllowanceJanToMar"
        value={config.mealAllowanceJanToMar}
        onChange={(event) => updateField('mealAllowanceJanToMar', event.target.value)}
        icon="restaurant"
      />
      <InputField
        label="VA Abr-Dez (R$)"
        id="mealAllowanceAprToDec"
        value={config.mealAllowanceAprToDec}
        onChange={(event) => updateField('mealAllowanceAprToDec', event.target.value)}
        icon="restaurant_menu"
      />
      <InputField
        label="% desconto VA"
        id="mealAllowanceDiscountRate"
        value={config.mealAllowanceDiscountRate}
        onChange={(event) => updateField('mealAllowanceDiscountRate', event.target.value)}
        icon="percent"
      />
      <InputField
        label="VT por dia (R$)"
        id="transportPerDay"
        value={config.transportPerDay}
        onChange={(event) => updateField('transportPerDay', event.target.value)}
        icon="directions_bus"
      />
      <InputField
        label="Máximo VT (% salário)"
        id="transportMaxPercent"
        value={config.transportMaxPercent}
        onChange={(event) => updateField('transportMaxPercent', event.target.value)}
        icon="savings"
      />
      <InputField
        label="Dependentes IRRF"
        id="dependents"
        type="number"
        value={config.dependents}
        onChange={(event) => updateField('dependents', event.target.value)}
        icon="people"
        min="0"
      />
      <InputField
        label="Outros descontos padrão (R$)"
        id="otherDeductionsDefault"
        value={config.otherDeductionsDefault}
        onChange={(event) => updateField('otherDeductionsDefault', event.target.value)}
        icon="money_off"
      />
      <InputField
        label="Dia do pagamento do salário"
        id="launchDay"
        type="number"
        value={config.launchDay}
        onChange={(event) => updateField('launchDay', event.target.value)}
        icon="calendar_today"
        min="1"
        max="31"
      />
      <SelectField
        label="1ª parcela do 13º"
        id="thirteenthFirstMonthIndex"
        value={config.thirteenthFirstMonthIndex}
        onChange={(event) => updateField('thirteenthFirstMonthIndex', event.target.value)}
        options={monthOptions}
      />
      <SelectField
        label="2ª parcela do 13º"
        id="thirteenthSecondMonthIndex"
        value={config.thirteenthSecondMonthIndex}
        onChange={(event) => updateField('thirteenthSecondMonthIndex', event.target.value)}
        options={monthOptions}
      />
    </div>
  );

  if (isLoading) {
    return (
      <>
        <Navigation
          title="Calculadora de Salário"
          onBack={() => navigate(-1)}
          onNext={() => navigate(-1)}
        />

        <div className="main-content">
          <div className="container">
            <Card>
              <span className="card-title">Carregando planejamento salarial...</span>
            </Card>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Navigation
        title="Calculadora de Salário"
        onBack={() => navigate(-1)}
        onNext={() => navigate(-1)}
      />

      <div className="main-content">
        <div className="container">
          <Card>
            <span className="card-title">Planejamento Salarial {selectedYear || ''}</span>
            <p style={{ marginBottom: '1rem', color: 'var(--color-text-secondary, #666)' }}>
              Estimativa para empregado mensalista com ano completo de trabalho. Férias, médias de horas extras,
              descontos e datas de pagamento podem variar conforme a folha real. Confira os resultados antes de lançá-los.
            </p>
            <p role="status" style={{ marginBottom: '1rem', color: projection.isEstimated ? '#a64b00' : 'var(--color-text-secondary, #666)' }}>
              {projection.isEstimated
                ? `Atenção: não há tabela cadastrada para ${selectedYear}; a projeção usa os valores de ${projection.tableYear} e não representa as regras oficiais do ano selecionado.`
                : `Tabelas de referência: ${projection.tableYear}.`}
            </p>
            <p style={{ marginBottom: '1rem', color: 'var(--color-text-secondary, #666)' }}>
              O salário da competência é lançado no dia informado do mês seguinte (padrão: dia 03).
              Em planejamentos salvos, confira o dia de pagamento configurado. Férias são lançadas três dias corridos antes do início;
              as parcelas do 13º são lançadas no dia 30 dos meses selecionados. Quando o mês não tiver o dia informado
              para o salário ou o 13º, usa-se o último dia. Pagamentos podem ser lançados em anos vizinhos.
              Se as férias já foram recebidas, informe o valor em Ajustes Mensais para não lançá-las novamente.
            </p>
            <p style={{ marginBottom: '1rem', color: 'var(--color-text-secondary, #666)' }}>
              Na segunda parcela do 13º é descontado o INSS; o IRRF do 13º integra os descontos do salário da competência.
            </p>
            {renderBaseFieldGrid()}
            {scheduleError && (
              <p role="alert" style={{ marginTop: '1rem', color: '#b91c1c' }}>
                Corrija o planejamento antes de salvar ou lançar: {scheduleError}
              </p>
            )}
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginTop: '1.5rem' }}>
              <button type="button" className="btn" onClick={handleSavePlanning} disabled={isSaving || isApplying || Boolean(scheduleError)}>
                {isSaving ? 'Salvando...' : 'Salvar planejamento'}
              </button>
              <button type="button" className="btn btn-nav" onClick={handleApplyToMonths} disabled={isSaving || isApplying || Boolean(scheduleError)}>
                {isApplying ? 'Lançando salários...' : 'Lançar salários nos meses'}
              </button>
            </div>
            {statusMessage && (
              <p style={{ marginTop: '1rem', color: 'var(--color-primary)' }}>{statusMessage}</p>
            )}
          </Card>

          <Card>
            <span className="card-title">Períodos de Férias</span>
            <p style={{ marginBottom: '1rem', color: 'var(--color-text-secondary, #666)' }}>
              Em vez de preencher férias mês a mês, defina cada período uma única vez. A página distribui os dias automaticamente nos meses afetados.
            </p>
            {config.vacationPeriods.length === 0 && (
              <p style={{ marginBottom: '1rem' }}>Nenhum período cadastrado.</p>
            )}
            {config.vacationPeriods.map((period, index) => (
              <div
                key={period.id}
                style={{
                  border: '1px solid #e5e7eb',
                  borderRadius: '12px',
                  padding: '1rem',
                  marginBottom: '1rem'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <strong>Período {index + 1}</strong>
                  <button type="button" className="btn red" onClick={() => removeVacationPeriod(period.id)}>
                    Remover
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                  <SelectField
                    label="Mês de início"
                    id={`vacation-start-month-${period.id}`}
                    value={period.startMonthIndex}
                    onChange={(event) => updateVacationPeriod(period.id, 'startMonthIndex', event.target.value)}
                    options={monthOptions}
                    placeholder="Selecione o mês"
                  />
                  <InputField
                    label="Dia de início"
                    id={`vacation-start-day-${period.id}`}
                    type="number"
                    value={period.startDay}
                    onChange={(event) => updateVacationPeriod(period.id, 'startDay', event.target.value)}
                    icon="today"
                    min="1"
                    max="31"
                  />
                  <InputField
                    label="Dias de férias"
                    id={`vacation-total-days-${period.id}`}
                    type="number"
                    value={period.totalDays}
                    onChange={(event) => updateVacationPeriod(period.id, 'totalDays', event.target.value)}
                    icon="calendar_month"
                    min="0"
                    max="90"
                  />
                  <InputField
                    label="Abono pecuniário (dias)"
                    id={`vacation-abono-days-${period.id}`}
                    type="number"
                    value={period.abonoDays}
                    onChange={(event) => updateVacationPeriod(period.id, 'abonoDays', event.target.value)}
                    icon="sell"
                    min="0"
                    max="30"
                  />
                  <InputField
                    label="Média H.Extras Férias"
                    id={`vacation-extra-hours-${period.id}`}
                    value={period.averageVacationExtraHours}
                    onChange={(event) => updateVacationPeriod(period.id, 'averageVacationExtraHours', event.target.value)}
                    icon="bolt"
                  />
                  <InputField
                    label="Média H.Extras Abono"
                    id={`vacation-abono-extra-hours-${period.id}`}
                    value={period.averageAbonoExtraHours}
                    onChange={(event) => updateVacationPeriod(period.id, 'averageAbonoExtraHours', event.target.value)}
                    icon="flare"
                  />
                </div>
              </div>
            ))}
            <button type="button" className="btn" onClick={addVacationPeriod}>
              + Adicionar período de férias
            </button>
          </Card>

          <Card>
            <span className="card-title">Ajustes Mensais</span>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '780px' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Mês</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Horas trabalhadas</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Dias VT</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>H.Extras 50%</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>H.Extras 100%</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>VA do mês</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Outros descontos</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Adiantamento de férias já recebido</th>
                  </tr>
                </thead>
                <tbody>
                  {monthsLowercase.map((monthKey, index) => {
                    const override = config.monthlyOverrides[monthKey];

                    return (
                      <tr key={monthKey} style={{ borderTop: '1px solid #e5e7eb' }}>
                        <td style={{ padding: '0.75rem' }}>{monthsPT[index]}</td>
                        <td style={{ padding: '0.75rem' }}>
                          <input
                            type="number"
                            value={override.workedHours}
                            onChange={(event) => updateMonthlyOverride(monthKey, 'workedHours', event.target.value)}
                            style={{ width: '100%' }}
                            min="0"
                            step="0.001"
                            placeholder="Automático"
                          />
                        </td>
                        <td style={{ padding: '0.75rem' }}>
                          <input
                            type="number"
                            value={override.transportDays}
                            onChange={(event) => updateMonthlyOverride(monthKey, 'transportDays', event.target.value)}
                            style={{ width: '100%' }}
                            min="0"
                            max="31"
                          />
                        </td>
                        <td style={{ padding: '0.75rem' }}>
                          <input
                            type="number"
                            value={override.extra50Hours}
                            onChange={(event) => updateMonthlyOverride(monthKey, 'extra50Hours', event.target.value)}
                            style={{ width: '100%' }}
                            min="0"
                            step="0.01"
                          />
                        </td>
                        <td style={{ padding: '0.75rem' }}>
                          <input
                            type="number"
                            value={override.extra100Hours}
                            onChange={(event) => updateMonthlyOverride(monthKey, 'extra100Hours', event.target.value)}
                            style={{ width: '100%' }}
                            min="0"
                            step="0.01"
                          />
                        </td>
                        <td style={{ padding: '0.75rem' }}>
                          <input
                            type="number"
                            value={override.mealAllowanceAmount}
                            onChange={(event) => updateMonthlyOverride(monthKey, 'mealAllowanceAmount', event.target.value)}
                            style={{ width: '100%' }}
                            min="0"
                            step="0.01"
                            placeholder="Automático"
                          />
                        </td>
                        <td style={{ padding: '0.75rem' }}>
                          <input
                            type="number"
                            value={override.otherDeductions}
                            onChange={(event) => updateMonthlyOverride(monthKey, 'otherDeductions', event.target.value)}
                            style={{ width: '100%' }}
                            min="0"
                            step="0.01"
                            placeholder="Padrão"
                          />
                        </td>
                        <td style={{ padding: '0.75rem' }}>
                          <input
                            type="number"
                            aria-label={`Adiantamento de férias já recebido - ${monthsPT[index]}`}
                            value={override.priorVacationAdvance}
                            onChange={(event) => updateMonthlyOverride(monthKey, 'priorVacationAdvance', event.target.value)}
                            style={{ width: '100%' }}
                            min="0"
                            step="0.01"
                            placeholder="Automático"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {!scheduleError && <Card>
            <span className="card-title">Resumo Anual</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
              <div>
                <strong>Total líquido da folha</strong>
                <p style={{ fontSize: '1.2rem', color: 'var(--color-primary)' }}>{projection.summary.formatted.totalNetPayroll}</p>
              </div>
              <div>
                <strong>Total estimado por competência</strong>
                <p style={{ fontSize: '1.2rem', color: 'var(--color-success)' }}>{projection.summary.formatted.totalReceived}</p>
              </div>
              <div>
                <strong>Total de férias e abonos</strong>
                <p style={{ fontSize: '1.2rem' }}>{projection.summary.formatted.totalVacation}</p>
              </div>
              <div>
                <strong>Total do 13º</strong>
                <p style={{ fontSize: '1.2rem' }}>{projection.summary.formatted.totalThirteenth}</p>
              </div>
              <div>
                <strong>Total FGTS</strong>
                <p style={{ fontSize: '1.2rem' }}>{projection.summary.formatted.totalFgts}</p>
              </div>
            </div>
          </Card>}

          <Card>
            <span className="card-title">Pagamentos previstos</span>
            {scheduleError ? <p>{scheduleError}</p> : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '360px' }}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ textAlign: 'left', padding: '0.75rem' }}>Data</th>
                      <th scope="col" style={{ textAlign: 'left', padding: '0.75rem' }}>Descrição</th>
                      <th scope="col" style={{ textAlign: 'right', padding: '0.75rem' }}>Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...scheduledPayments].sort((a, b) =>
                      a.year - b.year || monthsLowercase.indexOf(a.monthKey) - monthsLowercase.indexOf(b.monthKey) || Number(a.day) - Number(b.day)
                    ).map((payment) => (
                      <tr key={payment.id} style={{ borderTop: '1px solid #e5e7eb' }}>
                        <td style={{ padding: '0.75rem', whiteSpace: 'nowrap' }}>{payment.day.padStart(2, '0')}/{String(monthsLowercase.indexOf(payment.monthKey) + 1).padStart(2, '0')}/{payment.year}</td>
                        <td style={{ padding: '0.75rem' }}>{payment.description}</td>
                        <td style={{ padding: '0.75rem', textAlign: 'right', whiteSpace: 'nowrap' }}>{payment.credit.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {!scheduleError && <Card>
            <span className="card-title">Projeção Mês a Mês</span>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '1080px' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Mês</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Dias trabalhados</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Férias</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Salário base</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Proventos</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>INSS</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>IRRF</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>FGTS</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Descontos</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Líquido folha</th>
                    <th style={{ textAlign: 'left', padding: '0.75rem' }}>Total da competência</th>
                  </tr>
                </thead>
                <tbody>
                  {projection.months.map((month) => (
                    <tr key={month.monthKey} style={{ borderTop: '1px solid #e5e7eb' }}>
                      <td style={{ padding: '0.75rem' }}>{month.monthLabel}</td>
                      <td style={{ padding: '0.75rem' }}>{month.workedDays}</td>
                      <td style={{ padding: '0.75rem' }}>{month.vacationDays}</td>
                      <td style={{ padding: '0.75rem' }}>{month.formatted.monthSalary}</td>
                      <td style={{ padding: '0.75rem' }}>{month.formatted.totalProvents}</td>
                      <td style={{ padding: '0.75rem' }}>{(month.inssSalary + month.inssVacation + month.inssThirteenth).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                      <td style={{ padding: '0.75rem' }}>{month.irrf.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
                      <td style={{ padding: '0.75rem' }}>{month.formatted.fgts}</td>
                      <td style={{ padding: '0.75rem' }}>{month.formatted.totalDiscounts}</td>
                      <td style={{ padding: '0.75rem' }}>{month.formatted.netPayroll}</td>
                      <td style={{ padding: '0.75rem' }}>{month.formatted.totalReceived}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>}
        </div>
      </div>
    </>
  );
}
