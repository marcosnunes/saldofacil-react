/**
 * Detects if the app is running inside the Android WebView.
 * @returns {boolean} True if running in the Android app.
 */
const isAndroidApp = () => {
  return typeof window.android !== 'undefined' && typeof window.android.downloadFile === 'function';
};

/**
 * Triggers a file download, either through the Android interface or standard browser download.  
 * @param {string} base64Data - The base64 encoded file data.
 * @param {string} fileName - The name of the file to be saved.
 * @param {string} mimeType - The MIME type of the file.
 */
const downloadFile = (base64Data, fileName, mimeType) => {
  if (isAndroidApp()) {
    // If in Android app, use the JavascriptInterface
    window.android.downloadFile(base64Data, fileName, mimeType);
  } else {
    // Otherwise, use standard browser download
    const link = document.createElement('a');
    link.href = `data:${mimeType};base64,${base64Data}`;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
};

/**
 * Exports a specific HTML element to a PDF file.
 * @param {string} elementId - The ID of the HTML element to export.
 * @param {string} fileName - The desired name for the output PDF file.
 * @param {string} [orientation='p'] - The orientation of the PDF ('p' for portrait, 'l' for landscape).
 */
export const exportElementAsPDF = async (elementId, fileName, orientation = 'p') => {
  // Se não estiver no app Android, use o window.print() para desktop
  if (!isAndroidApp()) {
    // Preparar para impressão profissional
    const style = document.createElement('style');
    style.innerHTML = elementId === 'yearly-report-page' ? `
      @page {
        size: A4 landscape;
        margin: 8mm;
      }

      @media print {
        html, body {
          width: 100%;
          height: auto !important;
          min-height: 0 !important;
          margin: 0;
          padding: 0;
          background: white;
        }
        .no-print {
          display: none !important;
        }
        #yearly-report-page {
          width: 100%;
          margin: 0;
          padding: 0;
          background: white;
          overflow: visible;
        }
        #yearly-report-page .container {
          width: 100%;
          max-width: none;
          margin: 0;
          padding: 0;
        }
        #yearly-report-page .yearly-print-page {
          box-sizing: border-box;
          min-height: 194mm;
          display: flex;
          flex-direction: column;
          justify-content: safe center;
        }
        #yearly-report-page .yearly-print-page-break {
          page-break-after: always;
          break-after: page;
        }
        #yearly-report-page .chart-pdf-header {
          padding: 0.6rem 1rem;
          margin: 0 0 0.5rem;
          box-shadow: none;
          page-break-after: avoid;
          break-after: avoid;
        }
        #yearly-report-page .chart-header-content h2 {
          font-size: 1.2rem;
        }
        #yearly-report-page .chart-card {
          margin: 0 0 0.5rem;
          padding: 0.6rem;
          box-shadow: none;
          transition: none;
          page-break-inside: avoid;
          break-inside: avoid;
          overflow: visible;
        }
        #yearly-report-page .yearly-print-page > .chart-card:last-child {
          margin-bottom: 0;
        }
        #yearly-report-page .chart-header {
          margin-bottom: 0.4rem;
          padding-bottom: 0.4rem;
        }
        #yearly-report-page .chart-title {
          font-size: 1rem;
        }
        #yearly-report-page .chart-subtitle {
          font-size: 0.8rem;
        }
        #yearly-report-page .yearly-chart-box {
          padding: 0;
          overflow: visible;
        }
        #yearly-report-page .yearly-screen-chart {
          display: none !important;
        }
        #yearly-report-page .yearly-print-chart {
          display: block !important;
          overflow: visible;
        }
        #yearly-report-page .yearly-print-legend {
          display: flex;
          justify-content: center;
          align-items: center;
          gap: 1.25rem;
          margin-top: 0.75rem;
          color: #525f7f;
          font-size: 0.85rem;
          line-height: 1.2;
        }
        #yearly-report-page .yearly-print-legend-item {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          white-space: nowrap;
        }
        #yearly-report-page .yearly-print-legend-marker {
          display: inline-block;
          width: 16px;
          height: 0;
        }
        #yearly-report-page .yearly-chart-box .recharts-wrapper,
        #yearly-report-page .yearly-chart-box .recharts-surface {
          max-width: 100%;
          overflow: visible !important;
        }
        #yearly-report-page .yearly-chart-box svg {
          max-width: 100%;
        }
        #yearly-report-page .yearly-value-grid {
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 0.5rem;
          margin-top: 0.5rem;
        }
        #yearly-report-page .yearly-value-item {
          min-width: 0;
          padding: 0.6rem;
          box-shadow: none;
          page-break-inside: avoid;
          break-inside: avoid;
        }
        #yearly-report-page .yearly-value-header {
          margin-bottom: 0.4rem;
          padding-top: 0.2rem;
        }
        #yearly-report-page .yearly-value-year {
          font-size: 1rem;
        }
        #yearly-report-page .yearly-value-index {
          padding: 0.25rem 0.4rem;
          font-size: 0.65rem;
        }
        #yearly-report-page .yearly-value-amount {
          margin-bottom: 0;
          font-size: 1.1rem;
          letter-spacing: 0;
        }
        #yearly-report-page .yearly-value-change {
          padding-top: 0.25rem;
          font-size: 0.75rem;
        }
      }
    ` : `
      @media print {
        * {
          margin: 0;
          padding: 0;
        }
        html, body {
          width: 100%;
          height: 100%;
          background: white;
        }
        .main-content {
          background: white;
          padding: 20px;
        }
        .no-print {
          display: none !important;
        }
        .chart-pdf-header {
          page-break-after: avoid;
          border: 1px solid #e0e6ed;
        }
        .chart-card {
          page-break-inside: avoid;
          border: 1px solid #e0e6ed;
          margin-bottom: 20px;
        }
      }
    `;
    document.head.appendChild(style);
    if (elementId === 'yearly-report-page') {
      await new Promise(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      });
    }
    window.print();
    document.head.removeChild(style);
    return;
  }

  // Lógica de geração de PDF via html2canvas apenas para o app Android
  const input = document.getElementById(elementId);
  if (!input) {
    console.error(`Element with id "${elementId}" not found.`);
    alert(`Erro: Não foi possível encontrar o conteúdo para exportar.`);
    throw new Error(`Element with id "${elementId}" not found.`);
  }

  // Auto-detect landscape for charts pages
  if (elementId === 'charts-page' && orientation === 'p') {
    orientation = 'l'; // Use landscape for charts
  }

  const elementsToHide = document.querySelectorAll('.no-print');
  elementsToHide.forEach(el => el.style.setProperty('display', 'none', 'important'));

  // Wait for Recharts to fully render
  await new Promise(resolve => setTimeout(resolve, 800));

  try {
    const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
      import('html2canvas'),
      import('jspdf'),
    ]);

    // Expandir largura temporária para capturar gráficos em largura completa
    const originalWidth = input.style.width;
    const originalMaxWidth = input.style.maxWidth;
    input.style.width = '100%';
    input.style.maxWidth = 'none';

    // Força largura mínima para gráficos (1800px para landscape - garante 12 meses + labels)
    const minWidth = orientation === 'l' ? 1800 : 1400;
    const captureWidth = Math.max(input.scrollWidth, minWidth, window.innerWidth);

    const canvas = await html2canvas(input, {
      scale: 2,
      useCORS: true,
      logging: false,
      allowTaint: true,
      backgroundColor: '#ffffff',
      foreignObjectRendering: true,
      windowHeight: document.documentElement.scrollHeight,
      windowWidth: captureWidth,
    });

    // Restaurar largura original
    input.style.width = originalWidth;
    input.style.maxWidth = originalMaxWidth;

    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF(orientation, 'mm', 'a4');
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = pdf.internal.pageSize.getHeight();
    const margin = 8; // Margens otimizadas para landscape
    const contentWidth = pdfWidth - (margin * 2);
    const contentHeight = pdfHeight - (margin * 2);
    
    const imgWidth = canvas.width;
    const imgHeight = canvas.height;
    const ratio = imgWidth / imgHeight;
    
    // Always fit to width
    let width = contentWidth;
    let height = width / ratio;
    
    let position = margin;
    
    // Adicionar página com header profissional
    const date = new Date().toLocaleDateString('pt-BR');
    const time = new Date().toLocaleTimeString('pt-BR');
    
    // Header
    pdf.setFont('Poppins', 'bold');
    pdf.setFontSize(14);
    pdf.text('SaldoFácil', margin, margin - 3);
    
    pdf.setFont('Poppins', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(100, 100, 100);
    pdf.text(`Data: ${date} - Hora: ${time}`, pdfWidth - margin - 40, margin - 3);
    
    // Add first image
    pdf.setTextColor(0, 0, 0);
    pdf.addImage(imgData, 'PNG', margin, position + 5, width, height);
    
    let remainingHeight = height - contentHeight;
    
    // Add subsequent pages if needed
    while (remainingHeight > 0) {
      pdf.addPage();
      position = -remainingHeight + margin;
      pdf.addImage(imgData, 'PNG', margin, position, width, height);
      remainingHeight -= contentHeight;
    }

    const pdfOutput = pdf.output('blob');
    
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(pdfOutput);
      reader.onloadend = () => {
        const base64data = reader.result.split(',')[1];
        downloadFile(base64data, `${fileName}.pdf`, 'application/pdf');
        resolve();
      };
      reader.onerror = (error) => {
        console.error("FileReader error:", error);
        reject(error);
      };
    });

  } catch (error) {
    console.error("Error generating PDF:", error);
    alert("Ocorreu um erro ao gerar o PDF. Tente novamente.");
    throw error;
  } finally {
    elementsToHide.forEach(el => el.style.display = '');
  }
};

/**
 * Exports an array of data to an Excel file.
 * @param {Array<Object>} data - The array of data to export.
 * @param {string} fileName - The desired name for the output Excel file.
 * @param {string} sheetName - The name for the worksheet.
 */
export const exportDataAsExcel = async (data, fileName, sheetName = 'Dados') => {
  if (!data || data.length === 0) {
    alert("Não há dados para exportar.");
    return;
  }

  try {
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet(sheetName);

    // Adiciona cabeçalhos e dados
    if (data.length > 0) {
      const headers = Object.keys(data[0]);
      worksheet.columns = headers.map(header => ({
        header: header,
        key: header,
        width: 15
      }));

      data.forEach(row => {
        worksheet.addRow(row);
      });
    }

    // Gera buffer e converte para base64
    const buffer = await workbook.xlsx.writeBuffer();
    const base64 = buffer.toString('base64');

    downloadFile(base64, `${fileName}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

  } catch (error) {
    console.error("Error generating Excel file:", error);
    alert("Ocorreu um erro ao gerar o arquivo Excel. Tente novamente.");
  }
};

/**
 * Exports all months of a year to a single Excel file with separate sheets.
 * @param {object} database - Firebase database instance.
 * @param {string} userId - The user ID.
 * @param {number} selectedYear - The selected year.
 * @param {Array<string>} monthsLowercase - Array of month names in lowercase.
 * @param {Array<string>} monthsPT - Array of month names in Portuguese.
 */
export const exportYearAsExcel = async (database, userId, selectedYear, monthsLowercase, monthsPT) => {
  try {
    const { ref, get } = await import('firebase/database');
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    let hasData = false;

    for (let i = 0; i < 12; i++) {
      const monthKey = monthsLowercase[i];
      const monthName = monthsPT[i];

      const monthRef = ref(database, `users/${userId}/${selectedYear}/${monthKey}`);
      const snapshot = await get(monthRef);
      const monthData = snapshot.val();

      if (!monthData || !monthData.transactions) {
        continue;
      }

      hasData = true;
      const transactions = Object.values(monthData.transactions);

      // Calcular saldo parcial
      let runningBalance = Number(monthData.initialBalance) || 0;
      const transactionsWithBalance = transactions.map(t => {
        if (t.credit) runningBalance += Number(t.credit);
        if (t.debit) runningBalance -= Number(t.debit);
        return {
          Dia: t.day,
          Descrição: t.description,
          Crédito: t.credit || 0,
          Débito: t.debit || 0,
          'Saldo Parcial': runningBalance.toFixed(2)
        };
      });

      // Adicionar resumo
      transactionsWithBalance.push({});
      transactionsWithBalance.push({ Descrição: 'Resumo do Mês' });
      transactionsWithBalance.push({ Descrição: 'Saldo Inicial', Crédito: monthData.initialBalance || 0 });
      transactionsWithBalance.push({ Descrição: 'Total Crédito', Crédito: monthData.totalCredit || 0 });
      transactionsWithBalance.push({ Descrição: 'Total Débito', Crédito: monthData.totalDebit || 0 });
      transactionsWithBalance.push({ Descrição: 'Balanço', Crédito: monthData.balance || 0 });
      transactionsWithBalance.push({ Descrição: 'Saldo Final', Crédito: monthData.finalBalance || 0 });

      const worksheet = workbook.addWorksheet(monthName);
      
      if (transactionsWithBalance.length > 0) {
        const headers = Object.keys(transactionsWithBalance[0]).filter(key => transactionsWithBalance[0][key] !== undefined);
        worksheet.columns = headers.map(header => ({
          header: header,
          key: header,
          width: 15
        }));

        transactionsWithBalance.forEach(row => {
          worksheet.addRow(row);
        });
      }
    }

    if (!hasData) {
      alert("Não há dados para exportar neste ano.");
      return;
    }

    // Gera buffer e converte para base64
    const buffer = await workbook.xlsx.writeBuffer();
    const base64 = buffer.toString('base64');

    downloadFile(base64, `relatorio-completo-${selectedYear}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

  } catch (error) {
    console.error("Error generating yearly Excel file:", error);
    alert("Ocorreu um erro ao gerar o arquivo Excel do ano. Tente novamente.");
  }
};