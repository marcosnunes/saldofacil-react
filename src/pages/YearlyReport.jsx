import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ref, get } from 'firebase/database';
import { database } from '../config/firebase';
import { useAuth } from '../contexts/AuthContext';
import { getAvailableYears } from '../utils/helpers';
import { Navigation } from '../components';
import { exportElementAsPDF } from '../utils/export';
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

const colors = {
  primary: '#5e72e4',
  success: '#2dce89',
  danger: '#f5365c',
  info: '#11cdef',
  warning: '#fb6340',
  secondary: '#8898aa',
};

const chartConfig = {
  margin: { top: 20, right: 40, left: 20, bottom: 30 },
  cartesianGrid: {
    stroke: '#e0e6ed',
    strokeDasharray: '4 2',
    vertical: false,
  },
  tooltip: {
    contentStyle: {
      backgroundColor: 'rgba(255, 255, 255, 0.95)',
      border: '1px solid #e0e6ed',
      borderRadius: '8px',
      boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
    },
  },
  legend: {
    wrapperStyle: { paddingTop: '20px' },
    iconType: 'line',
    fontSize: 13,
  },
};

function getYearlyTrendData(data) {
  if (data.length === 0) return [];

  const firstYear = Number(data[0].year);
  const points = data.map((item) => ({
    x: Number(item.year) - firstYear,
    y: item.balance,
  }));

  if (points.length === 1) {
    return data.map((item) => ({ ...item, trend: item.balance }));
  }

  if (points.length === 2) {
    const slope = (points[1].y - points[0].y) / (points[1].x - points[0].x);
    return data.map((item, index) => ({
      ...item,
      trend: points[0].y + slope * points[index].x,
    }));
  }

  const sums = points.reduce((totals, { x, y }) => {
    totals.x += x;
    totals.x2 += x ** 2;
    totals.x3 += x ** 3;
    totals.x4 += x ** 4;
    totals.y += y;
    totals.xy += x * y;
    totals.x2y += x ** 2 * y;
    return totals;
  }, { x: 0, x2: 0, x3: 0, x4: 0, y: 0, xy: 0, x2y: 0 });

  const matrix = [
    [points.length, sums.x, sums.x2],
    [sums.x, sums.x2, sums.x3],
    [sums.x2, sums.x3, sums.x4],
  ];
  const values = [sums.y, sums.xy, sums.x2y];
  const determinant = (m) => (
    m[0][0] * m[1][1] * m[2][2]
    + m[0][1] * m[1][2] * m[2][0]
    + m[0][2] * m[1][0] * m[2][1]
    - m[0][2] * m[1][1] * m[2][0]
    - m[0][0] * m[1][2] * m[2][1]
    - m[0][1] * m[1][0] * m[2][2]
  );
  const replaceColumn = (column) => matrix.map((row, rowIndex) => (
    row.map((value, columnIndex) => columnIndex === column ? values[rowIndex] : value)
  ));
  const determinantA = determinant(matrix);

  if (determinantA === 0) {
    const slope = (points[points.length - 1].y - points[0].y)
      / (points[points.length - 1].x - points[0].x);
    return data.map((item, index) => ({
      ...item,
      trend: points[0].y + slope * points[index].x,
    }));
  }

  const constant = determinant(replaceColumn(0)) / determinantA;
  const linear = determinant(replaceColumn(1)) / determinantA;
  const quadratic = determinant(replaceColumn(2)) / determinantA;

  return data.map((item, index) => ({
    ...item,
    trend: quadratic * points[index].x ** 2 + linear * points[index].x + constant,
  }));
}

export default function YearlyReport() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [yearlyData, setYearlyData] = useState([]);
  const [loading, setLoading] = useState(true);
  const yearlyTrendData = getYearlyTrendData(yearlyData);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    const fetchYearlyData = async () => {
      try {
        // Buscar os anos disponíveis do usuário
        const availableYears = await getAvailableYears(user.uid);
        
        if (availableYears.length === 0) {
          setYearlyData([]);
          setLoading(false);
          return;
        }

        const promises = availableYears.map(async (year) => {
          try {
            const monthKey = 'december';
            const yearRef = ref(database, `users/${user.uid}/${year}/${monthKey}`);
            const snapshot = await get(yearRef);
            const data = snapshot.val();
            return {
              year: year.toString(),
              balance: data?.finalBalance ? parseFloat(data.finalBalance) : 0,
            };
          } catch {
            return {
              year: year.toString(),
              balance: 0,
            };
          }
        });

        const results = await Promise.all(promises);
        
        const filtered = results.filter(item => item.balance > 0);
        
        setYearlyData(filtered.length > 0 ? filtered : results); // Show all if no data with balance > 0
        setLoading(false);
      } catch {
        setYearlyData([]);
        setLoading(false);
      }
    };

    fetchYearlyData();

  }, [user]);

  return (
    <>
      <Navigation
        title="Relatório Anual de Saldos"
        onBack={() => navigate('/')}
      />

      <div id="yearly-report-page" className="main-content charts-page">
        <div className="container">
          <div className="yearly-print-page yearly-print-page-break">
            {/* Chart Header */}
            <div className="chart-pdf-header">
              <div className="chart-header-content">
                <h2>📊 Evolução de Saldos Anuais</h2>
                <p className="chart-subtitle">Comparativo do saldo final de dezembro ao longo dos anos</p>
                <span className="chart-date">{new Date().toLocaleDateString('pt-BR')}</span>
              </div>
            </div>

            {/* Bar Chart Card */}
            <div className="chart-card yearly-bar-chart-card">
              <div className="chart-header">
                <div>
                  <h3 className="chart-title">Evolução do Saldo Final (Dezembro)</h3>
                  <p className="chart-subtitle">Saldos finais de dezembro por ano</p>
                </div>
              </div>

              {loading ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#525f7f' }}>
                  <p>Carregando dados...</p>
                </div>
              ) : yearlyData.length === 0 ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#525f7f' }}>
                  <p>Nenhum dado disponível</p>
                </div>
              ) : (
                <>
                  <div className="yearly-chart-box yearly-screen-chart">
                    <ResponsiveContainer width="100%" height={320}>
                      <BarChart data={yearlyData} {...chartConfig}>
                        <CartesianGrid {...chartConfig.cartesianGrid} />
                        <XAxis
                          dataKey="year"
                          stroke="#525f7f"
                          style={{ fontSize: '0.875rem' }}
                        />
                        <YAxis
                          stroke="#525f7f"
                          style={{ fontSize: '0.875rem' }}
                          tickFormatter={(value) => `R$ ${(value / 1000).toFixed(1).replace('.', ',')}k`}
                        />
                        <Tooltip
                          {...chartConfig.tooltip}
                          formatter={(value) => [`R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Saldo']}
                        />
                        <Legend {...chartConfig.legend} />
                        <Bar
                          dataKey="balance"
                          fill={colors.primary}
                          name="Saldo Final"
                          radius={[8, 8, 0, 0]}
                          animationDuration={1000}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="yearly-chart-box yearly-print-chart" style={{ display: 'none' }}>
                    <BarChart data={yearlyData} width={1000} height={320} margin={chartConfig.margin}>
                      <CartesianGrid {...chartConfig.cartesianGrid} />
                      <XAxis
                        dataKey="year"
                        stroke="#525f7f"
                        style={{ fontSize: '0.875rem' }}
                      />
                      <YAxis
                        stroke="#525f7f"
                        style={{ fontSize: '0.875rem' }}
                        tickFormatter={(value) => `R$ ${(value / 1000).toFixed(1).replace('.', ',')}k`}
                      />
                      <Bar
                        dataKey="balance"
                        fill={colors.primary}
                        name="Saldo Final"
                        radius={[8, 8, 0, 0]}
                        isAnimationActive={false}
                      />
                    </BarChart>
                    <div className="yearly-print-legend">
                      <span className="yearly-print-legend-item">
                        <span
                          className="yearly-print-legend-marker"
                          style={{ borderTop: `3px solid ${colors.primary}` }}
                        />
                        Saldo Final
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="yearly-print-page yearly-print-page-break">
            <div className="chart-card yearly-trend-chart-card">
              <div className="chart-header">
                <div>
                  <h3 className="chart-title">📈 Linha de Tendência dos Saldos Anuais</h3>
                  <p className="chart-subtitle">Evolução dos saldos finais de dezembro e tendência ao longo dos anos</p>
                </div>
              </div>

              {loading ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#525f7f' }}>
                  <p>Carregando dados...</p>
                </div>
              ) : yearlyTrendData.length === 0 ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#525f7f' }}>
                  <p>Nenhum dado disponível</p>
                </div>
              ) : (
                <>
                  <div className="yearly-chart-box yearly-screen-chart">
                    <ResponsiveContainer width="100%" height={320}>
                      <LineChart data={yearlyTrendData} margin={chartConfig.margin}>
                        <CartesianGrid {...chartConfig.cartesianGrid} />
                        <XAxis
                          dataKey="year"
                          stroke="#525f7f"
                          style={{ fontSize: '0.875rem' }}
                        />
                        <YAxis
                          stroke="#525f7f"
                          style={{ fontSize: '0.875rem' }}
                          tickFormatter={(value) => `R$ ${(value / 1000).toFixed(1).replace('.', ',')}k`}
                        />
                        <Tooltip
                          {...chartConfig.tooltip}
                          formatter={(value) => [`R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, 'Saldo']}
                        />
                        <Legend {...chartConfig.legend} />
                        <Line
                          type="monotone"
                          dataKey="balance"
                          stroke={colors.info}
                          strokeWidth={2.5}
                          dot={{ fill: colors.info, r: 4 }}
                          activeDot={{ r: 6 }}
                          name="Saldo Anual"
                        />
                        <Line
                          type="monotone"
                          dataKey="trend"
                          stroke={colors.warning}
                          strokeWidth={2.5}
                          strokeDasharray="5 5"
                          dot={false}
                          name="Linha de Tendência"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="yearly-chart-box yearly-print-chart" style={{ display: 'none' }}>
                    <LineChart data={yearlyTrendData} width={1000} height={320} margin={chartConfig.margin}>
                      <CartesianGrid {...chartConfig.cartesianGrid} />
                      <XAxis
                        dataKey="year"
                        stroke="#525f7f"
                        style={{ fontSize: '0.875rem' }}
                      />
                      <YAxis
                        stroke="#525f7f"
                        style={{ fontSize: '0.875rem' }}
                        tickFormatter={(value) => `R$ ${(value / 1000).toFixed(1).replace('.', ',')}k`}
                      />
                      <Line
                        type="monotone"
                        dataKey="balance"
                        stroke={colors.info}
                        strokeWidth={2.5}
                        dot={{ fill: colors.info, r: 4 }}
                        activeDot={{ r: 6 }}
                        name="Saldo Anual"
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="trend"
                        stroke={colors.warning}
                        strokeWidth={2.5}
                        strokeDasharray="5 5"
                        dot={false}
                        name="Linha de Tendência"
                        isAnimationActive={false}
                      />
                    </LineChart>
                    <div className="yearly-print-legend">
                      <span className="yearly-print-legend-item">
                        <span
                          className="yearly-print-legend-marker"
                          style={{ borderTop: `3px solid ${colors.info}` }}
                        />
                        Saldo Anual
                      </span>
                      <span className="yearly-print-legend-item">
                        <span
                          className="yearly-print-legend-marker"
                          style={{ borderTop: `3px dashed ${colors.warning}` }}
                        />
                        Linha de Tendência
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="yearly-print-page">
            {/* Yearly Values Grid */}
            <div className="chart-card">
              <div className="chart-header">
                <div>
                  <h3 className="chart-title">💰 Saldos Finais por Ano</h3>
                  <p className="chart-subtitle">Detalhes com ranking e variação de crescimento</p>
                </div>
              </div>

              {loading ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#525f7f' }}>
                  <p>Carregando dados...</p>
                </div>
              ) : yearlyData.length === 0 ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#525f7f' }}>
                  <p>Nenhum dado disponível</p>
                </div>
              ) : (
                <div className="yearly-value-grid">
                  {yearlyData.map((item, index) => {
                    const prevYear = index > 0 ? yearlyData[index - 1].balance : item.balance;
                    const percentChange = index > 0
                      ? ((item.balance - prevYear) / prevYear * 100).toFixed(2)
                      : 0;
                    const isGrowth = percentChange >= 0;

                    return (
                      <div className="yearly-value-item" key={item.year}>
                        <div className="yearly-value-header">
                          <span className="yearly-value-year">{item.year}</span>
                          <span className={`yearly-value-index ${index === 0 ? 'first' : index === 1 ? 'second' : 'other'}`}>
                            #{index + 1}
                          </span>
                        </div>
                        <div className="yearly-value-amount">
                          R$ {item.balance.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        {index > 0 && (
                          <div className={`yearly-value-change ${isGrowth ? 'positive' : 'negative'}`}>
                            <span className="change-arrow">{isGrowth ? '📈' : '📉'}</span>
                            <span className="change-percent">{Math.abs(percentChange)}%</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div className="chart-card no-print chart-export-card">
            <span className="card-title">📥 Exportar Relatório</span>
            <p style={{ marginBottom: '1.5rem', color: '#8898aa' }}>
              Exporte os gráficos e os saldos anuais para um arquivo PDF.
            </p>
            <button
              className="btn btn-export"
              onClick={() => exportElementAsPDF('yearly-report-page', 'relatorio-anual-saldos', 'l')}
              style={{
                backgroundColor: '#5e72e4',
                color: 'white',
                border: 'none',
                padding: '12px 24px',
                borderRadius: '8px',
                cursor: 'pointer',
                fontSize: '1rem',
                fontWeight: '500',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                transition: 'all 0.3s ease',
              }}
            >
              📄 Exportar para PDF
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
