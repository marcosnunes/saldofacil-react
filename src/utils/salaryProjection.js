import { monthsLowercase, monthsPT, formatCurrency } from './helpers';
import rawTaxTables from '../data/salaryTaxTables.json';

function normalizeBracket(bracket) {
  return {
    limit: bracket.limit === null || bracket.limit === undefined ? Infinity : Number(bracket.limit),
    rate: Number(bracket.rate) || 0,
    deduction: Number(bracket.deduction) || 0
  };
}

function normalizeTaxTables(source) {
  return Object.fromEntries(
    Object.entries(source).map(([year, tables]) => [
      year,
      {
        ...tables,
        inss: Array.isArray(tables.inss) ? tables.inss.map(normalizeBracket) : [],
        irrf: Array.isArray(tables.irrf) ? tables.irrf.map(normalizeBracket) : [],
        dependentDeduction: Number(tables.dependentDeduction) || 0
      }
    ])
  );
}

const TAX_TABLES_BY_YEAR = normalizeTaxTables(rawTaxTables);

const DEFAULT_TRANSPORT_DAYS = [20, 16, 22, 21, 20, 22, 22, 22, 22, 21, 22, 23];

function toNumber(value, fallback = 0) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;

    const normalized = trimmed.includes(',') && trimmed.includes('.')
      ? trimmed.replace(/\./g, '').replace(',', '.')
      : trimmed.replace(',', '.');
    if (!normalized) return fallback;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  return fallback;
}

function roundCurrency(value) {
  return Math.round((Number(value) || 0) * 100 + 1e-8) / 100;
}

function distributeAmount(amount, weights) {
  if (amount < 0 || weights.some((weight) => !Number.isFinite(weight) || weight < 0)) {
    throw new Error('Os valores de férias não podem ser negativos.');
  }
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (amount === 0) return weights.map(() => 0);
  if (totalWeight <= 0) throw new Error('Não foi possível ratear os valores de férias.');

  const cents = Math.round(amount * 100);
  const shares = weights.map((weight, index) => {
    const exact = cents * weight / totalWeight;
    return { index, cents: Math.floor(exact), fraction: exact - Math.floor(exact) };
  });
  const remaining = cents - shares.reduce((sum, share) => sum + share.cents, 0);
  const ranked = [...shares].sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let index = 0; index < remaining; index += 1) ranked[index].cents += 1;
  return shares.map((share) => share.cents / 100);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function resolveYearTables(year) {
  const supportedYears = Object.keys(TAX_TABLES_BY_YEAR)
    .map(Number)
    .sort((a, b) => a - b);

  if (supportedYears.includes(year)) {
    return { taxTables: TAX_TABLES_BY_YEAR[year], tableYear: year };
  }

  if (year < supportedYears[0]) {
    return { taxTables: TAX_TABLES_BY_YEAR[supportedYears[0]], tableYear: supportedYears[0] };
  }

  const tableYear = supportedYears.filter((supportedYear) => supportedYear <= year).pop();
  return { taxTables: TAX_TABLES_BY_YEAR[tableYear], tableYear };
}

export function calculateBracketTax(baseValue, table) {
  const base = toNumber(baseValue);
  if (base <= 0) return 0;

  for (const bracket of table) {
    if (base <= bracket.limit) {
      return roundCurrency(Math.max(0, (base * bracket.rate) - bracket.deduction));
    }
  }

  const lastBracket = table[table.length - 1];
  return roundCurrency(Math.max(0, (base * lastBracket.rate) - lastBracket.deduction));
}

export function calculateInss(baseValue, table) {
  const base = Math.max(0, toNumber(baseValue));
  return calculateBracketTax(Math.min(base, table[table.length - 1].limit), table);
}

export function calculateIrrf(income, inss, dependents, tables) {
  const legalDeductions = inss + dependents * tables.dependentDeduction;
  const base = roundCurrency(Math.max(0, income - Math.max(legalDeductions, tables.simplifiedDeduction)));
  const tax = calculateBracketTax(base, tables.irrf);
  const reduction = tables.irrfReduction;
  let discount = 0;
  if (income <= reduction.fullLimit) {
    discount = reduction.fullAmount;
  } else if (income <= reduction.partialLimit) {
    discount = Math.max(0, reduction.partialConstant - reduction.partialFactor * income);
  }
  return { base, tax: roundCurrency(Math.max(0, tax - roundCurrency(discount))) };
}

function createMonthOverride(index) {
  return {
    workedHours: '',
    transportDays: String(DEFAULT_TRANSPORT_DAYS[index] || 22),
    extra50Hours: '0',
    extra100Hours: '0',
    otherDeductions: '',
    priorVacationAdvance: '',
    mealAllowanceAmount: ''
  };
}

export function createEmptyVacationPeriod() {
  return {
    id: `vac-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    startMonthIndex: '',
    startDay: '1',
    totalDays: '0',
    abonoDays: '0',
    averageVacationExtraHours: '0',
    averageAbonoExtraHours: '0'
  };
}

export function createDefaultSalaryConfig() {
  return {
    employeeName: '',
    baseSalary: '4863,11',
    monthlyHours: '220',
    hoursPerDay: '7,333333',
    raisePercent: '7,71',
    raiseMonthIndex: '2',
    mealAllowanceJanToMar: '805',
    mealAllowanceAprToDec: '900',
    mealAllowanceDiscountRate: '20',
    transportPerDay: '12',
    transportMaxPercent: '6',
    launchDay: '3',
    dependents: '0',
    otherDeductionsDefault: '0',
    thirteenthFirstMonthIndex: '10',
    thirteenthSecondMonthIndex: '11',
    monthlyOverrides: Object.fromEntries(
      monthsLowercase.map((monthKey, index) => [monthKey, createMonthOverride(index)])
    ),
    vacationPeriods: []
  };
}

export function mergeSalaryConfig(savedConfig = {}) {
  const defaults = createDefaultSalaryConfig();
  const savedOverrides = savedConfig.monthlyOverrides || {};

  return {
    ...defaults,
    ...savedConfig,
    monthlyOverrides: Object.fromEntries(
      monthsLowercase.map((monthKey, index) => [
        monthKey,
        {
          ...createMonthOverride(index),
          ...(savedOverrides[monthKey] || {})
        }
      ])
    ),
    vacationPeriods: Array.isArray(savedConfig.vacationPeriods)
      ? savedConfig.vacationPeriods.map((period) => ({ ...createEmptyVacationPeriod(), ...period }))
      : []
  };
}

function buildVacationDistribution(periods, year) {
  const distribution = monthsLowercase.map(() => ({
    vacationDays: 0,
    abonoDays: 0,
    vacationExtraHours: 0,
    abonoExtraHours: 0,
    periods: []
  }));

  for (const rawPeriod of periods) {
    if (rawPeriod.startMonthIndex === '' || rawPeriod.startMonthIndex == null) continue;
    const monthIndex = Number(rawPeriod.startMonthIndex);
    const startDay = Math.round(toNumber(rawPeriod.startDay, 1));
    const totalDays = clamp(Math.round(toNumber(rawPeriod.totalDays, 0)), 0, 90);

    if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11 || startDay < 1 ||
        startDay > new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate() || totalDays <= 0) {
      continue;
    }

    const period = {
      ...rawPeriod,
      startMonthIndex: monthIndex,
      startDay,
      totalDays,
      abonoDays: clamp(Math.round(toNumber(rawPeriod.abonoDays, 0)), 0, 30),
      averageVacationExtraHours: toNumber(rawPeriod.averageVacationExtraHours, 0),
      averageAbonoExtraHours: toNumber(rawPeriod.averageAbonoExtraHours, 0)
    };

    let remainingDays = totalDays;
    let currentMonthIndex = monthIndex;
    let currentStartDay = startDay;

    while (remainingDays > 0 && currentMonthIndex < 12) {
      const availableDays = new Date(Date.UTC(year, currentMonthIndex + 1, 0)).getUTCDate() - currentStartDay + 1;
      const allocatedDays = Math.min(remainingDays, availableDays);
      distribution[currentMonthIndex].vacationDays += allocatedDays;
      distribution[currentMonthIndex].periods.push({
        id: period.id,
        allocatedDays,
        startsHere: currentMonthIndex === monthIndex,
        abonoDays: currentMonthIndex === monthIndex ? period.abonoDays : 0,
        vacationExtraHours: currentMonthIndex === monthIndex ? period.averageVacationExtraHours : 0,
        abonoExtraHours: currentMonthIndex === monthIndex ? period.averageAbonoExtraHours : 0
      });

      if (currentMonthIndex === monthIndex) {
        distribution[currentMonthIndex].abonoDays += period.abonoDays;
        distribution[currentMonthIndex].vacationExtraHours += period.averageVacationExtraHours;
        distribution[currentMonthIndex].abonoExtraHours += period.averageAbonoExtraHours;
      }

      remainingDays -= allocatedDays;
      currentMonthIndex += 1;
      currentStartDay = 1;
    }
  }

  return distribution;
}

export function buildSalaryProjection(config, year) {
  const safeConfig = mergeSalaryConfig(config);
  const numericYear = Number(year);
  const { taxTables, tableYear } = resolveYearTables(numericYear);
  const vacationByMonth = buildVacationDistribution(safeConfig.vacationPeriods, numericYear);

  const baseSalary = toNumber(safeConfig.baseSalary);
  const monthlyHours = toNumber(safeConfig.monthlyHours, 220);
  const hoursPerDay = toNumber(safeConfig.hoursPerDay, 7.3333333333);
  const raisePercent = toNumber(safeConfig.raisePercent) / 100;
  const raiseMonthIndex = clamp(Math.round(toNumber(safeConfig.raiseMonthIndex, 2)), 0, 11);
  const adjustedSalary = roundCurrency(baseSalary * (1 + raisePercent));
  const mealAllowanceJanToMar = toNumber(safeConfig.mealAllowanceJanToMar);
  const mealAllowanceAprToDec = toNumber(safeConfig.mealAllowanceAprToDec);
  const mealDiscountRate = toNumber(safeConfig.mealAllowanceDiscountRate) / 100;
  const transportPerDay = toNumber(safeConfig.transportPerDay);
  const transportMaxPercent = toNumber(safeConfig.transportMaxPercent) / 100;
  const dependents = clamp(Math.round(toNumber(safeConfig.dependents, 0)), 0, 99);
  const otherDefault = toNumber(safeConfig.otherDeductionsDefault);
  const firstThirteenthMonth = clamp(Math.round(toNumber(safeConfig.thirteenthFirstMonthIndex, 10)), 0, 11);
  const secondThirteenthMonth = clamp(Math.round(toNumber(safeConfig.thirteenthSecondMonthIndex, 11)), 0, 11);

  const months = monthsLowercase.map((monthKey, monthIndex) => {
    const override = safeConfig.monthlyOverrides?.[monthKey] || createMonthOverride(monthIndex);
    const monthVacation = vacationByMonth[monthIndex];
    const monthSalary = monthIndex >= raiseMonthIndex ? adjustedSalary : baseSalary;
    const hourlyRate = monthlyHours > 0 ? monthSalary / monthlyHours : 0;
    const vacationDays = clamp(monthVacation.vacationDays, 0, 30);
    const workedDays = clamp(30 - vacationDays, 0, 30);
    const derivedWorkedHours = Math.max(0, monthlyHours - vacationDays * hoursPerDay);
    const workedHours = override.workedHours === ''
      ? derivedWorkedHours
      : toNumber(override.workedHours, derivedWorkedHours);
    const extra50Hours = toNumber(override.extra50Hours);
    const extra100Hours = toNumber(override.extra100Hours);
    const vacationHours = vacationDays * hoursPerDay;
    const abonoDays = monthVacation.abonoDays;
    const abonoHours = abonoDays * hoursPerDay;
    const vacationExtraHours = monthVacation.vacationExtraHours;
    const abonoExtraHours = monthVacation.abonoExtraHours;

    const regularSalary = roundCurrency(workedHours * hourlyRate);
    const extra50Amount = roundCurrency(extra50Hours * hourlyRate * 1.5);
    const extra100Amount = roundCurrency(extra100Hours * hourlyRate * 2);
    const vacationAmount = roundCurrency(vacationHours * hourlyRate);
    const vacationThird = roundCurrency(vacationAmount / 3);
    const abonoAmount = roundCurrency(abonoHours * hourlyRate);
    const abonoThird = roundCurrency(abonoAmount / 3);
    const vacationExtraAmount = roundCurrency(vacationExtraHours * hourlyRate);
    const abonoExtraAmount = roundCurrency(abonoExtraHours * hourlyRate);

    const firstThirteenthSalary = firstThirteenthMonth >= raiseMonthIndex ? adjustedSalary : baseSalary;
    const firstThirteenthAmount = roundCurrency(firstThirteenthSalary / 2);
    const thirteenthAmount = roundCurrency(
      (firstThirteenthMonth === monthIndex ? firstThirteenthAmount : 0) +
      (secondThirteenthMonth === monthIndex ? Math.max(0, monthSalary - firstThirteenthAmount) : 0)
    );

    const totalProvents = roundCurrency(
      regularSalary +
      extra50Amount +
      extra100Amount +
      vacationAmount +
      vacationThird +
      abonoAmount +
      abonoThird +
      vacationExtraAmount +
      abonoExtraAmount +
      thirteenthAmount
    );

    const inssSalaryBase = roundCurrency(regularSalary + extra50Amount + extra100Amount);
    const inssVacationBase = roundCurrency(vacationAmount + vacationThird + vacationExtraAmount);
    const totalInssBase = roundCurrency(inssSalaryBase + inssVacationBase);
    const totalInss = calculateInss(totalInssBase, taxTables.inss);
    const inssSalary = totalInssBase > 0 ? roundCurrency(totalInss * inssSalaryBase / totalInssBase) : 0;
    const inssVacation = roundCurrency(totalInss - inssSalary);
    const inssThirteenth = secondThirteenthMonth === monthIndex
      ? calculateInss(monthSalary, taxTables.inss)
      : 0;

    const irrfComponents = roundCurrency(
      regularSalary + extra50Amount + extra100Amount + vacationAmount + vacationThird + vacationExtraAmount + abonoThird
    );
    const regularIrrf = calculateIrrf(irrfComponents, inssSalary + inssVacation, dependents, taxTables);
    const irrfBase = regularIrrf.base;
    const irrfThirteenth = secondThirteenthMonth === monthIndex
      ? calculateIrrf(monthSalary, inssThirteenth, dependents, taxTables).tax
      : 0;
    const irrf = roundCurrency(regularIrrf.tax + irrfThirteenth);

    const mealAllowanceAmount = toNumber(
      override.mealAllowanceAmount,
      monthIndex <= 2 ? mealAllowanceJanToMar : mealAllowanceAprToDec
    );
    const mealDiscount = roundCurrency(mealAllowanceAmount * mealDiscountRate);
    const transportDays = clamp(Math.round(toNumber(override.transportDays, DEFAULT_TRANSPORT_DAYS[monthIndex] || 22)), 0, 31);
    const transportDiscount = roundCurrency(
      Math.min(transportDays * transportPerDay, regularSalary * transportMaxPercent)
    );
    const otherDeductions = roundCurrency(toNumber(override.otherDeductions, otherDefault));

    const vacationIrrfBase = roundCurrency(vacationAmount + vacationThird + vacationExtraAmount + abonoThird);
    const vacationIrrf = irrfComponents > 0
      ? roundCurrency(regularIrrf.tax * vacationIrrfBase / irrfComponents)
      : 0;
    const estimatedVacationAdvance = vacationDays > 0 || abonoDays > 0
      ? roundCurrency(
        vacationAmount + vacationThird + abonoAmount + abonoThird + vacationExtraAmount + abonoExtraAmount - inssVacation - vacationIrrf
      )
      : 0;
    const hasPriorAdvance = override.priorVacationAdvance !== '' && override.priorVacationAdvance != null;
    const vacationAdvance = hasPriorAdvance
      ? roundCurrency(toNumber(override.priorVacationAdvance))
      : estimatedVacationAdvance;

    const totalDiscounts = roundCurrency(
      inssSalary +
      inssVacation +
      inssThirteenth +
      irrf +
      mealDiscount +
      transportDiscount +
      otherDeductions +
      vacationAdvance
    );
    const netPayroll = roundCurrency(totalProvents - totalDiscounts);
    const totalReceived = roundCurrency(netPayroll + (hasPriorAdvance ? 0 : vacationAdvance));
    const fgts = roundCurrency((regularSalary + extra50Amount + extra100Amount + vacationAmount + vacationThird + vacationExtraAmount + thirteenthAmount) * taxTables.fgtsRate);

    return {
      monthIndex,
      monthKey,
      monthLabel: monthsPT[monthIndex],
      monthSalary,
      hourlyRate: roundCurrency(hourlyRate),
      workedDays,
      workedHours: roundCurrency(workedHours),
      vacationDays,
      vacationHours: roundCurrency(vacationHours),
      abonoDays,
      extra50Hours,
      extra100Hours,
      transportDays,
      mealAllowanceAmount,
      regularSalary,
      extra50Amount,
      extra100Amount,
      vacationAmount,
      vacationThird,
      abonoAmount,
      abonoThird,
      vacationExtraAmount,
      abonoExtraAmount,
      thirteenthAmount,
      totalProvents,
      inssSalary,
      inssVacation,
      inssThirteenth,
      irrfThirteenth,
      vacationIrrf,
      vacationParts: monthVacation.periods,
      hasPriorAdvance,
      irrfBase,
      irrf,
      mealDiscount,
      transportDiscount,
      otherDeductions,
      vacationAdvance,
      totalDiscounts,
      netPayroll,
      totalReceived,
      launchAmount: totalReceived,
      fgts,
      formatted: {
        monthSalary: formatCurrency(monthSalary),
        regularSalary: formatCurrency(regularSalary),
        totalProvents: formatCurrency(totalProvents),
        totalDiscounts: formatCurrency(totalDiscounts),
        netPayroll: formatCurrency(netPayroll),
        totalReceived: formatCurrency(totalReceived),
        launchAmount: formatCurrency(totalReceived),
        fgts: formatCurrency(fgts)
      }
    };
  });

  const summary = months.reduce((accumulator, month) => {
    accumulator.totalNetPayroll += month.netPayroll;
    accumulator.totalReceived += month.totalReceived;
    accumulator.totalFgts += month.fgts;
    accumulator.totalThirteenth += month.thirteenthAmount;
    accumulator.totalVacation += month.vacationAmount + month.vacationThird + month.abonoAmount + month.abonoThird;
    return accumulator;
  }, {
    totalNetPayroll: 0,
    totalReceived: 0,
    totalFgts: 0,
    totalThirteenth: 0,
    totalVacation: 0
  });

  return {
    months,
    summary: {
      totalNetPayroll: roundCurrency(summary.totalNetPayroll),
      totalReceived: roundCurrency(summary.totalReceived),
      totalFgts: roundCurrency(summary.totalFgts),
      totalThirteenth: roundCurrency(summary.totalThirteenth),
      totalVacation: roundCurrency(summary.totalVacation),
      formatted: {
        totalNetPayroll: formatCurrency(summary.totalNetPayroll),
        totalReceived: formatCurrency(summary.totalReceived),
        totalFgts: formatCurrency(summary.totalFgts),
        totalThirteenth: formatCurrency(summary.totalThirteenth),
        totalVacation: formatCurrency(summary.totalVacation)
      }
    },
    taxTables,
    tableYear,
    isEstimated: tableYear !== numericYear
  };
}

export function buildSalaryPayments(config, year, projection) {
  const launchDay = Number(config.launchDay);
  if (!Number.isInteger(launchDay) || launchDay < 1 || launchDay > 31) {
    throw new Error('Informe um dia de lançamento válido entre 1 e 31.');
  }
  const firstThirteenthMonth = Number(config.thirteenthFirstMonthIndex);
  const secondThirteenthMonth = Number(config.thirteenthSecondMonthIndex);
  if (config.thirteenthFirstMonthIndex === '' || config.thirteenthFirstMonthIndex == null ||
      config.thirteenthSecondMonthIndex === '' || config.thirteenthSecondMonthIndex == null ||
      !Number.isInteger(firstThirteenthMonth) || !Number.isInteger(secondThirteenthMonth) ||
      firstThirteenthMonth < 0 || firstThirteenthMonth > 11 ||
      secondThirteenthMonth < 0 || secondThirteenthMonth > 11 ||
      firstThirteenthMonth >= secondThirteenthMonth) {
    throw new Error('A 1ª parcela do 13º deve ser em um mês anterior à 2ª parcela.');
  }
  const payments = [];
  const vacationPayments = new Map();
  const vacationIds = new Set();
  const vacationRanges = [];
  for (const period of config.vacationPeriods) {
    if (vacationIds.has(period.id)) {
      throw new Error('Há períodos de férias com identificadores duplicados. Remova-os e cadastre-os novamente.');
    }
    vacationIds.add(period.id);
    const days = Number(period.totalDays);
    if (period.totalDays === '' || days === 0) continue;
    if (period.startMonthIndex === '' || period.startMonthIndex == null) {
      throw new Error('Selecione o mês de início de cada período de férias.');
    }
    const month = Number(period.startMonthIndex);
    const day = Number(period.startDay);
    if (!Number.isInteger(month) || month < 0 || month > 11 || !Number.isInteger(day) ||
        day < 1 || day > new Date(Date.UTC(year, month + 1, 0)).getUTCDate() ||
        !Number.isInteger(days) || days < 1 || days > 90) {
      throw new Error('Informe uma data válida e de 1 a 90 dias para cada período de férias.');
    }
    const start = new Date(Date.UTC(year, month, day));
    const end = new Date(Date.UTC(year, month, day + days - 1));
    if (end.getUTCFullYear() !== year) {
      throw new Error('Férias que terminam no ano seguinte ainda não podem ser lançadas automaticamente. Ajuste o período antes de continuar.');
    }
    if (vacationRanges.some((range) => start <= range.end && end >= range.start)) {
      throw new Error('Os períodos de férias não podem ter datas sobrepostas ou duplicadas.');
    }
    vacationRanges.push({ start, end });
    const date = new Date(Date.UTC(year, month, day - 3));
    vacationPayments.set(period.id, { date, amount: 0 });
  }

  for (const month of projection.months) {
    const salaryDate = new Date(Date.UTC(year, month.monthIndex + 1, 1));
    salaryDate.setUTCDate(Math.min(launchDay, new Date(Date.UTC(salaryDate.getUTCFullYear(), salaryDate.getUTCMonth() + 1, 0)).getUTCDate()));
    const thirteenthNet = roundCurrency(month.thirteenthAmount - month.inssThirteenth);
    const salaryAmount = roundCurrency(month.netPayroll - thirteenthNet);
    if (salaryAmount > 0) {
      payments.push({ id: `salary-projection-${year}-salary-${month.monthKey}`, description: 'Salário', amount: salaryAmount, date: salaryDate });
    } else if (salaryAmount < 0) {
      throw new Error(`O salário líquido de ${month.monthLabel} é negativo; ajuste os valores antes de lançar.`);
    }
    if (thirteenthNet > 0) {
      const lastDay = new Date(Date.UTC(year, month.monthIndex + 1, 0)).getUTCDate();
      payments.push({ id: `salary-projection-${year}-thirteenth-${month.monthKey}`, description: '13º salário', amount: thirteenthNet, date: new Date(Date.UTC(year, month.monthIndex, Math.min(30, lastDay))) });
    } else if (thirteenthNet < 0) {
      throw new Error(`O 13º líquido de ${month.monthLabel} é negativo; ajuste os valores antes de lançar.`);
    }
    if (month.hasPriorAdvance || month.vacationAdvance <= 0 || month.vacationParts.length === 0) continue;
    const vacationDays = month.vacationParts.map((part) => part.allocatedDays);
    const abonoDays = month.vacationParts.map((part) => part.abonoDays);
    const vacationExtraHours = month.vacationParts.map((part) => part.vacationExtraHours);
    const abonoExtraHours = month.vacationParts.map((part) => part.abonoExtraHours);
    const vacationAmounts = distributeAmount(month.vacationAmount, vacationDays);
    const vacationThirds = distributeAmount(month.vacationThird, vacationDays);
    const abonoAmounts = distributeAmount(month.abonoAmount, abonoDays);
    const abonoThirds = distributeAmount(month.abonoThird, abonoDays);
    const vacationExtras = distributeAmount(month.vacationExtraAmount, vacationExtraHours);
    const abonoExtras = distributeAmount(month.abonoExtraAmount, abonoExtraHours);
    const inssBases = vacationAmounts.map((amount, index) =>
      roundCurrency(amount + vacationThirds[index] + vacationExtras[index])
    );
    const irrfBases = inssBases.map((amount, index) => roundCurrency(amount + abonoThirds[index]));
    const inssShares = distributeAmount(month.inssVacation, inssBases);
    const irrfShares = distributeAmount(month.vacationIrrf, irrfBases);
    month.vacationParts.forEach((part, index) => {
      const amount = roundCurrency(
        inssBases[index] + abonoAmounts[index] + abonoThirds[index] + abonoExtras[index] -
        inssShares[index] - irrfShares[index]
      );
      const payment = vacationPayments.get(part.id);
      if (payment) payment.amount = roundCurrency(payment.amount + amount);
    });
  }
  for (const [id, payment] of vacationPayments) {
    if (payment.amount > 0) {
      payments.push({ id: `salary-projection-${year}-vacation-${id}`, description: 'Férias', ...payment });
    }
  }
  return payments.map(({ id, description, amount, date }) => ({
    id,
    description,
    credit: amount,
    debit: 0,
    day: String(date.getUTCDate()),
    year: date.getUTCFullYear(),
    monthKey: monthsLowercase[date.getUTCMonth()],
    tithe: false,
    dayBalance: 0,
    isSalaryProjection: true,
    salaryProjectionYear: year
  }));
}

export function mergeSalaryPayments(monthData, payments, sourceYear, year, monthKey) {
  const legacyId = `salary-${sourceYear}-${monthKey}`;
  const transactions = Object.values(monthData.transactions || {}).filter((transaction) =>
    !(transaction.isSalaryProjection && (
      Number(transaction.salaryProjectionYear) === sourceYear ||
      (year === sourceYear && transaction.id === legacyId)
    ))
  );
  const additions = payments.filter((payment) => payment.year === year && payment.monthKey === monthKey)
    .map((payment) => {
      const transaction = { ...payment };
      delete transaction.year;
      delete transaction.monthKey;
      return transaction;
    });
  return sortTransactionsByDay([...transactions, ...additions]);
}

export function prepareSalaryYearUpdates(yearData, payments, sourceYear, year) {
  const nextTransactions = monthsLowercase.map((monthKey) => mergeSalaryPayments(
    yearData[monthKey] || {}, payments, sourceYear, year, monthKey
  ));
  const changed = monthsLowercase.map((monthKey, index) =>
    JSON.stringify(Object.values(yearData[monthKey]?.transactions || {})) !== JSON.stringify(nextTransactions[index])
  );
  const firstChanged = changed.indexOf(true);
  if (firstChanged === -1) return {};
  const lastExisting = monthsLowercase.reduce((last, monthKey, index) =>
    yearData[monthKey] || nextTransactions[index].length ? index : last, firstChanged);
  let previousFinalBalance = firstChanged > 0
    ? Number(yearData[monthsLowercase[firstChanged - 1]]?.finalBalance)
    : NaN;
  const updates = {};
  for (let monthIndex = firstChanged; monthIndex <= lastExisting; monthIndex += 1) {
    const monthKey = monthsLowercase[monthIndex];
    const monthData = yearData[monthKey] || {};
    const normalized = recalculateMonthData({
      ...monthData,
      initialBalance: monthIndex > 0 && Number.isFinite(previousFinalBalance)
        ? previousFinalBalance.toFixed(2)
        : (monthData.initialBalance ?? '0.00'),
      transactions: nextTransactions[monthIndex]
    });
    updates[monthKey] = normalized;
    previousFinalBalance = Number(normalized.finalBalance);
  }
  return updates;
}

export function sortTransactionsByDay(transactions = []) {
  return [...transactions].sort((first, second) => {
    const firstDay = Number(first.day) || 0;
    const secondDay = Number(second.day) || 0;

    if (firstDay !== secondDay) {
      return firstDay - secondDay;
    }

    return String(first.description || '').localeCompare(String(second.description || ''));
  });
}

export function recalculateMonthData(monthData = {}) {
  const initialBalance = Number(monthData.initialBalance) || 0;
  const creditCardBalance = Number(monthData.creditCardBalance) || 0;
  const investmentTotal = Number(monthData.investmentTotal) || 0;
  const transactions = monthData.transactions ? Object.values(monthData.transactions) : [];

  let tithe = 0;
  let totalCredit = 0;
  let transactionDebitTotal = 0;

  transactions.forEach((transaction) => {
    totalCredit += Number(transaction.credit) || 0;
    transactionDebitTotal += Number(transaction.debit) || 0;

    if (transaction.credit && transaction.tithe) {
      tithe += Number(transaction.credit) * 0.1;
    }
  });

  const totalOutflow = transactionDebitTotal + creditCardBalance - investmentTotal;
  const finalBalance = initialBalance + totalCredit - totalOutflow;
  const balance = totalCredit - totalOutflow;
  const percentage = totalCredit > 0 ? (totalOutflow / totalCredit) * 100 : 0;

  return {
    ...monthData,
    transactions,
    initialBalance: initialBalance.toFixed(2),
    creditCardBalance: creditCardBalance.toFixed(2),
    investmentTotal,
    tithe: tithe.toFixed(2),
    totalCredit: totalCredit.toFixed(2),
    totalDebit: totalOutflow.toFixed(2),
    finalBalance: finalBalance.toFixed(2),
    balance: balance.toFixed(2),
    percentage: `${percentage.toFixed(2)}%`
  };
}