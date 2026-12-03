import { useState, useRef, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useYear } from "../contexts/YearContext";
import { useAuth } from "../contexts/AuthContext";
import { Navigation } from "../components";
import { fetchAndSaveDataForAI, formatCurrency } from "../utils/helpers";
import {
  EMPTY_MEMORY, loadAIMemory, saveAIMemory, memoryToPrompt,
  parseMemoryCommand, addFact, addAlias, addExample, hasMemory,
} from "../utils/aiMemory";
import { buildIndex, search } from "../utils/aiSearch";
import { useLocalAI } from "../hooks/useLocalAI";

const generationMessages = [
  "Contando moedas e organizando as ideias...",
  "Fazendo as contas com calma (sem calculadora de feira)...",
  "Conferindo os números antes de responder...",
  "Quase lá: transformando dados em uma resposta clara...",
];

function logAIUI(event, details = {}) {
  console.info(`[LOCAL-AI][renderer] ${event}`, details);
  window.desktop?.localAILog?.(event, details);
}

function AIGenerationModal({ onCancel }) {
  const [messageIndex, setMessageIndex] = useState(0);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setMessageIndex(index => (index + 1) % generationMessages.length);
    }, 2600);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    const handleKeyDown = event => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  return (
    <div className="ai-generation-overlay">
      <section
        className="ai-generation-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-generation-title"
        aria-describedby="ai-generation-message"
      >
        <div className="ai-generation-art" aria-hidden="true">
          <span className="ai-generation-orbit ai-generation-orbit-one" />
          <span className="ai-generation-orbit ai-generation-orbit-two" />
          <span className="ai-generation-coin material-icons">paid</span>
          <span className="ai-generation-spark ai-generation-spark-one material-icons">auto_awesome</span>
          <span className="ai-generation-spark ai-generation-spark-two material-icons">star</span>
        </div>
        <p className="ai-generation-eyebrow">Assistente local</p>
        <h2 id="ai-generation-title">A IA está pensando</h2>
        <p id="ai-generation-message" className="ai-generation-message" aria-live="polite">
          {generationMessages[messageIndex]}
        </p>
        <div className="ai-generation-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <p className="ai-generation-hint">A resposta aparecerá completa assim que estiver pronta.</p>
        <button type="button" className="ai-generation-cancel" onClick={onCancel} autoFocus>
          Cancelar <kbd>Esc</kbd>
        </button>
      </section>
    </div>
  );
}

export default function AIReports() {
  const { user } = useAuth();
  const { selectedYear: yearFromContext } = useYear();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [question, setQuestion] = useState("");
  const [report, setReport] = useState("Preparando dados para análise...");
  const [loading, setLoading] = useState(false);
  const [isDataReady, setIsDataReady] = useState(false);
  const [fullData, setFullData] = useState(null);
  const chatEndRef = useRef(null);
  const [memory, setMemory] = useState(EMPTY_MEMORY);
  const [memoryLoaded, setMemoryLoaded] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [newFact, setNewFact] = useState("");
  const [newTerm, setNewTerm] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [history, setHistory] = useState([]);
  const [lastExchange, setLastExchange] = useState(null);
  const [correcting, setCorrecting] = useState(false);
  const [correction, setCorrection] = useState("");
  const pendingQuestionRef = useRef("");

  // Local AI hook
  const {
    isLoaded: isModelLoaded,
    isLoading: isModelLoading,
    isGenerating,
    response: aiResponse,
    error: aiError,
    statusMessage,
    loadModel,
    generate,
    prewarm,
    cancel,
    canUseLocal
  } = useLocalAI();

  const handleCancelGeneration = useCallback(() => {
    cancel();
    setLoading(false);
    setReport("Geração cancelada. Faça uma nova pergunta quando quiser.");
  }, [cancel]);

  const getYear = useCallback(() => searchParams.get("year") || yearFromContext, [searchParams, yearFromContext]);

  useEffect(() => {
    if (canUseLocal || !window.desktop?.localAIWarmup) return;
    loadModel();
    // Aquece o modelo uma única vez ao entrar na tela de IA.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      Object.keys(localStorage)
        .filter(key => key.startsWith("report_data_") || key === "local_ai_model_download_confirmed")
        .forEach(key => localStorage.removeItem(key));
    } catch {
      if (import.meta.env.DEV) console.warn("Unable to clear the legacy AI cache.");
    }

    if (user) {
      setIsDataReady(false);
      setReport("Preparando dados para análise...");
      (async () => {
        try {
          const result = await fetchAndSaveDataForAI(user.uid);
          if (result) {
            setFullData(result);
            setIsDataReady(true);
            setReport("Olá! Eu sou o assistente de IA. Pergunte-me sobre seus gastos.");
          } else {
            setIsDataReady(false);
            setReport("Erro ao preparar dados para análise. Tente novamente.");
          }
        } catch (error) {
          logAIUI("ui.context_prepare_failed", {
            errorName: error instanceof Error ? error.name : typeof error,
            errorMessage: error instanceof Error ? error.message : "Falha ao preparar os dados financeiros.",
          });
          setIsDataReady(false);
          setReport("Erro ao preparar dados para análise. Tente novamente.");
        }
      })();
    } else {
      setReport("Aguardando autenticação do usuário...");
    }
  }, [user]);

  useEffect(() => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [report]);

  // Keep the report in sync with the bundled local model.
  useEffect(() => {
    if (isDataReady) {
      if (isModelLoading) {
        setReport(statusMessage);
      } else if (isModelLoaded) {
        setReport("Olá! Eu sou o assistente de IA. Pergunte-me sobre seus gastos.");
      } else {
        setReport(statusMessage);
      }
    }
  }, [isDataReady, isModelLoaded, isModelLoading, statusMessage]);

  // Update report with AI generation progress
  useEffect(() => {
    if (aiResponse) {
      setReport(aiResponse);
    }
  }, [aiResponse]);

  // Handle AI errors
  useEffect(() => {
    if (aiError) {
      setReport(`Erro: ${aiError}`);
      setLoading(false);
    }
  }, [aiError]);

  // Handle AI generation completion
  useEffect(() => {
    if (!isGenerating && aiResponse && loading) {
      setLoading(false);
      setQuestion("");
      const q = pendingQuestionRef.current;
      if (q) {
        setHistory(prev => [...prev, { q, a: aiResponse }].slice(-2));
        setLastExchange({ q, a: aiResponse });
        setCorrecting(false);
        setCorrection("");
      }
    }
  }, [isGenerating, aiResponse, loading]);

  // Memória do usuário (persistida em aiMemory/{uid})
  useEffect(() => {
    if (!user) return;
    let active = true;
    loadAIMemory(user.uid)
      .then(m => { if (active) setMemory(m); })
      .catch(err => logAIUI("ui.memory_load_failed", { message: err instanceof Error ? err.message : "erro" }))
      .finally(() => { if (active) setMemoryLoaded(true); });
    return () => { active = false; };
  }, [user]);

  const atualizarMemoria = useCallback(fn => {
    setMemory(prev => {
      const next = fn(prev);
      if (next !== prev && user) {
        saveAIMemory(user.uid, next).catch(err =>
          logAIUI("ui.memory_save_failed", { message: err instanceof Error ? err.message : "erro" }));
      }
      return next;
    });
  }, [user]);

  const normalizar = t => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const MESES_PT = ["Janeiro", "Fevereiro", "Mar\u00e7o", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const MESES_KEYS = ["january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december"];

  function mesesCitados(pergunta) {
    const p = normalizar(pergunta);
    return MESES_PT.filter(mes => new RegExp(`\\b${normalizar(mes)}\\b`).test(p));
  }

  function objectEntries(value) {
    if (Array.isArray(value)) return value.map((item, index) => [String(index), item]);
    return Object.entries(value || {});
  }

  function availableDataYears() {
    if (!fullData) return [];
    const roots = ["users", "creditCardData", "creditCardBalances", "investmentsData", "investmentBalances", "tithes"];
    return [...new Set([
      ...roots.flatMap(root => Object.keys(fullData[root] || {}).filter(key => /^\d{4}$/.test(key))),
      ...Object.keys(fullData.users?.salaryPlanning || {}).filter(key => /^\d{4}$/.test(key))
    ])]
      .sort((a, b) => Number(a) - Number(b));
  }

  function getYearData(year) {
    return fullData?.users?.[String(year)] || {};
  }

  function getMonthKey(month) {
    const normalized = normalizar(month);
    const ptIndex = MESES_PT.findIndex(name => normalizar(name) === normalized);
    if (ptIndex !== -1) return MESES_KEYS[ptIndex];
    if (MESES_KEYS.includes(normalized)) return normalized;
    return MESES_KEYS.find(key => normalized.startsWith(key)) || null;
  }

  function recordMonth(record, fallback) {
    const itemMonth = typeof record?.month === "string" ? record.month.split(" ")[0] : "";
    const key = getMonthKey(itemMonth || fallback);
    return key ? MESES_PT[MESES_KEYS.indexOf(key)] : null;
  }

  function montarResumoAnual(somenteMeses, somenteAno) {
    if (!fullData) return "";
    const years = availableDataYears().filter(year => !somenteAno || year === String(somenteAno));
    const lines = ["RESUMO DOS DADOS FINANCEIROS PERSISTIDOS (valores em reais; os registros completos seguem na busca relacionada):"];

    years.forEach(year => {
      const yearData = getYearData(year);
      const monthEntries = Object.entries(yearData).filter(([key]) => getMonthKey(key));
      const selectedMonths = somenteMeses
        ? monthEntries.filter(([key]) => somenteMeses.includes(MESES_PT[MESES_KEYS.indexOf(getMonthKey(key))]))
        : monthEntries;
      lines.push(`\n## ${year}`);
      selectedMonths.forEach(([monthKey, monthData]) => {
        const month = MESES_PT[MESES_KEYS.indexOf(getMonthKey(monthKey))];
        const data = monthData || {};
        const transactionCount = objectEntries(data.transactions).filter(([, tx]) => tx && typeof tx === "object").length;
        lines.push(`${month}: I=${data.initialBalance ?? 0}; C=${data.totalCredit ?? 0}; D=${data.totalDebit ?? 0}; F=${data.finalBalance ?? 0}; B=${data.balance ?? 0}; %= ${data.percentage ?? "0.00%"}; dízimo=${data.tithe ?? 0}; cartão=${data.creditCardBalance ?? 0}; investimento=${data.investmentTotal ?? 0}; lançamentos=${transactionCount}.`);
      });

      const creditCard = objectEntries(fullData.creditCardData?.[year]);
      const investments = objectEntries(fullData.investmentsData?.[year]);
      const tithes = objectEntries(fullData.tithes?.[year]);
      const sum = (items, field) => items.reduce((total, [, item]) => total + (Number(item?.[field]) || 0), 0);
      const selectedItems = items => somenteMeses
        ? items.filter(([, item]) => somenteMeses.includes(recordMonth(item, null)))
        : items;
      const selectedCreditCard = selectedItems(creditCard);
      const selectedInvestments = selectedItems(investments);
      const selectedTithes = selectedItems(tithes);
      const creditCardBalances = fullData.creditCardBalances?.[year] || {};
      const investmentBalances = fullData.investmentBalances?.[year] || {};
      const selectedBalances = balances => somenteMeses
        ? Object.fromEntries(Object.entries(balances).filter(([id]) => somenteMeses.includes(recordMonth(null, id))))
        : balances;
      lines.push(`Cart\u00e3o: ${selectedCreditCard.length} registros, total ${sum(selectedCreditCard, "value").toFixed(2)}; saldos ${JSON.stringify(selectedBalances(creditCardBalances))}.`);
      lines.push(`Investimentos: ${selectedInvestments.length} registros, aplica\u00e7\u00f5es ${sum(selectedInvestments, "debit").toFixed(2)}, resgates ${sum(selectedInvestments, "credit").toFixed(2)}; saldos ${JSON.stringify(selectedBalances(investmentBalances))}.`);
      lines.push(`D\u00edzimos: ${selectedTithes.length} registros, total ${sum(selectedTithes, "value").toFixed(2)}.`);
      if (!somenteMeses) {
        const salaryPlanning = fullData.users?.salaryPlanning?.[year];
        if (salaryPlanning) lines.push(`Planejamento salarial: ${JSON.stringify(salaryPlanning.summary || {})}.`);
      }
    });

    return lines.join("\n");
  }

  const searchIndexRef = useRef({ source: null, index: null });
  function lancamentosRelevantes(pergunta, options = {}) {
    if (!fullData) return { text: "", complete: false };
    if (searchIndexRef.current.source !== fullData) {
      const docs = [];
      const addRecord = (path, record, year, month) => {
        if (record === null || record === undefined) return;
        const serialized = typeof record === "string" ? record : JSON.stringify(record);
        docs.push({
          text: `${path} ${serialized}`,
          linha: `${path}: ${serialized}`,
          year: String(year || ""),
          month: month || null
        });
      };

      Object.entries(fullData.users || {}).forEach(([year, yearData]) => {
        if (!/^\d{4}$/.test(year)) {
          if (year !== "salaryPlanning") addRecord(`users/${year}`, yearData);
          return;
        }
        Object.entries(yearData || {}).forEach(([monthKey, monthData]) => {
          const month = recordMonth(null, monthKey);
          if (!month) {
            addRecord(`users/${year}/${monthKey}`, monthData, year);
            return;
          }
          const { transactions, ...monthFields } = monthData || {};
          addRecord(`users/${year}/${monthKey}`, monthFields, year, month);
          objectEntries(transactions).forEach(([id, transaction]) => {
            addRecord(`Transa\u00e7\u00e3o ${year}/${month}/${id}`, transaction, year, month);
          });
        });
      });

      Object.entries(fullData.users?.salaryPlanning || {}).forEach(([year, plan]) => {
        addRecord(`Planejamento salarial ${year}`, plan, year);
      });

      ["creditCardData", "creditCardBalances", "investmentsData", "investmentBalances", "tithes"].forEach(root => {
        Object.entries(fullData[root] || {}).forEach(([year, yearData]) => {
          objectEntries(yearData).forEach(([id, record]) => {
            const month = recordMonth(record, id);
            addRecord(`${root}/${year}/${id}`, record, year, month);
          });
        });
      });

      searchIndexRef.current = { source: fullData, index: buildIndex(docs) };
    }

    const { index } = searchIndexRef.current;
    const matches = search(index, pergunta, 25);
    const targetMonths = options.months || [];
    const targetYear = options.year ? String(options.year) : "";
    const explicitYear = normalizar(pergunta).match(/\b\d{4}\b/)?.[0];
    if (targetMonths.length && targetYear) {
      const monthRecords = index.docs.filter(doc => doc.year === targetYear && targetMonths.includes(doc.month));
      const allMonthLines = monthRecords.map(doc => doc.linha).join("\n");
      return { text: allMonthLines, complete: allMonthLines.length <= 10000 };
    }
    if (explicitYear && /lan[cç]amento|transa[cç][aã]o|compra|registro|listar|lista|todos|todas/.test(normalizar(pergunta))) {
      const yearLines = index.docs.filter(doc => doc.year === explicitYear).map(doc => doc.linha).join("\n");
      return { text: yearLines, complete: yearLines.length <= 10000 };
    }

    const lines = [];
    let length = 0;
    for (const doc of matches) {
      if (length + doc.linha.length + 1 > 10000) break;
      lines.push(doc.linha);
      length += doc.linha.length + 1;
    }
    return { text: lines.join("\n"), complete: true };
  }

  const PALAVRAS_ANALISE = /compar|diferenca|variacao|evolucao|por ?que|como |dica|economiz|reduzir|sugest|categoria|onde|principal|tendencia|previs|vale a pena|devo |posso /;

  const PALAVRAS_SIMPLES = new Set(["qual", "quais", "quanto", "quanta", "foi", "fui", "e", "o", "a", "os", "as", "de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas", "meu", "minha", "meus", "minhas", "um", "uma", "eu", "me", "diga", "mostre", "mostra", "ver", "veja", "total", "ano", "mes", "meses", "que", "mais", "menos", "maior", "menor", "tive", "tenho", "ficou", "ficaram", "deu", "saldo", "saldos", "inicial", "final", "receita", "receitas", "recebi", "entrada", "entradas", "credito", "creditos", "despesa", "despesas", "gastei", "gasto", "gastos", "gastar", "debito", "debitos", "saida", "saidas", "paguei", "dizimo", "dizimos", "caro", "barato", "dispendioso", "ganhei", "no", "durante", "ate", "por", "favor"]);

  // Perguntas de leitura simples (um número) são respondidas sem a IA.
  function responderDireto(pergunta) {
    if (!fullData || pergunta.length > 70) return null;
    const p = normalizar(pergunta);
    if (PALAVRAS_ANALISE.test(p)) return null;
    const targetYear = p.match(/\b\d{4}\b/)?.[0] || String(getYear());
    const yearData = getYearData(targetYear);
    if (!Object.keys(yearData).length) return null;

    const nomesMeses = new Set(MESES_PT.map(normalizar));
    const tokens = p.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
    const soSimples = tokens.every(t => PALAVRAS_SIMPLES.has(t) || nomesMeses.has(t) || /^\d{4}$/.test(t));
    if (!soSimples) return null;

    const metrica = (() => {
      if (/saldo inicial/.test(p)) return { chave: "initialBalance", nome: "saldo inicial" };
      if (/saldo/.test(p)) return { chave: "finalBalance", nome: "saldo final" };
      if (/receita|recebi|entrada|credito|ganh/.test(p)) return { chave: "totalCredit", nome: "total de receitas" };
      if (/despesa|gast|debito|saida|paguei/.test(p)) return { chave: "totalDebit", nome: "total de despesas" };
      if (/dizimo/.test(p)) return { chave: "tithe", nome: "dízimo" };
      return null;
    })();
    if (!metrica) return null;

    const meses = mesesCitados(pergunta);
    if (meses.length >= 1 && meses.length <= 3) {
      const linhas = meses.map(mes => {
        const monthKey = MESES_KEYS[MESES_PT.indexOf(mes)];
        const valor = Number(yearData[monthKey]?.[metrica.chave]) || 0;
        return `${mes}: ${formatCurrency(valor, "BRL")}`;
      });
      return `${metrica.nome.charAt(0).toUpperCase()}${metrica.nome.slice(1)} (${targetYear}):\n${linhas.join("\n")}`;
    }

    if (meses.length === 0 && /\b(mes|meses)\b/.test(p) && /mais|maior|menos|menor|caro|barato|dispendios/.test(p)
      && ["totalCredit", "totalDebit"].includes(metrica.chave)) {
      const lista = MESES_PT
        .map((mes, index) => ({ mes, valor: Number(yearData[MESES_KEYS[index]]?.[metrica.chave]) || 0 }))
        .filter(m => m.valor > 0)
        .sort((a, b) => b.valor - a.valor);
      if (!lista.length) return null;
      const menor = /menos|menor|barato/.test(p);
      const alvo = menor ? lista[lista.length - 1] : lista[0];
      return `${menor ? "Menor" : "Maior"} ${metrica.nome} do ano: ${alvo.mes}, com ${formatCurrency(alvo.valor, "BRL")}.`;
    }

    if (meses.length === 0 && /\b(ano|anual|total)\b/.test(p) && ["totalCredit", "totalDebit", "tithe"].includes(metrica.chave)) {
      const total = MESES_KEYS.reduce((s, monthKey) => s + (Number(yearData[monthKey]?.[metrica.chave]) || 0), 0);
      return `${metrica.nome.charAt(0).toUpperCase()}${metrica.nome.slice(1)} em ${targetYear}: ${formatCurrency(total, "BRL")}.`;
    }
    return null;
  }

  function prefixoAno(year) {
    const mem = memoryToPrompt(memory);
    return `Ano: ${year}\n\n${mem ? `${mem}\n\n` : ""}${montarResumoAnual()}\n\n`;
  }

  function blocoConversa() {
    if (!history.length) return "";
    const clip = (t, n) => String(t).replace(/\s+/g, " ").trim().slice(0, n);
    return `CONVERSA RECENTE:\n${history.map(h => `Usuário: ${clip(h.q, 150)}\nAssistente: ${clip(h.a, 300)}`).join("\n")}\n\n`;
  }

  // Pré-carrega o ano (com a memória) no cache do modelo para as perguntas amplas começarem mais rápido.
  useEffect(() => {
    if (!isModelLoaded || !isDataReady || !fullData || !memoryLoaded) return;
    const year = getYear();
    if (year) {
      const prefix = prefixoAno(year);
      if (prefix.length <= 50000) prewarm(prefix);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isModelLoaded, isDataReady, fullData, memoryLoaded, memory]);

  function responderComando(texto) {
    const cmd = parseMemoryCommand(texto);
    if (!cmd) return null;
    if (cmd.type === "fact") {
      atualizarMemoria(m => addFact(m, cmd.text));
      return `Anotado! Vou lembrar que: ${cmd.text}`;
    }
    atualizarMemoria(m => addAlias(m, cmd.term, cmd.category));
    return `Combinado! Daqui em diante "${cmd.term}" será tratado como ${cmd.category}.`;
  }

  function registrarAprovacao() {
    if (!lastExchange) return;
    atualizarMemoria(m => addExample(m, lastExchange.q, lastExchange.a));
    setLastExchange(null);
    setReport(prev => `${prev}\n\n👍 Obrigado! Vou usar esta resposta como referência.`);
  }

  function enviarCorrecao(e) {
    e.preventDefault();
    if (!correction.trim()) return;
    atualizarMemoria(m => addFact(m, `Correção do usuário (sobre "${lastExchange?.q?.slice(0, 80) || "pergunta anterior"}"): ${correction}`));
    setCorrecting(false);
    setCorrection("");
    setLastExchange(null);
    setReport(prev => `${prev}\n\n👎 Anotado! Vou levar essa correção em conta nas próximas respostas.`);
  }

  async function askAI(e) {
    e.preventDefault();
    const year = getYear();
    logAIUI("ui.submit_received", {
      hasQuestion: Boolean(question.trim()),
      yearAvailable: Boolean(year),
      modelReady: isModelLoaded,
      dataReady: isDataReady,
    });

    if (!question.trim()) {
      logAIUI("ui.submit_blocked", { reason: "empty_question" });
      setReport("Por favor, digite uma pergunta.");
      return;
    }
    if (!year) {
      logAIUI("ui.submit_blocked", { reason: "year_unavailable" });
      setReport("Erro: Ano não especificado.");
      return;
    }
    const comando = responderComando(question.trim());
    if (comando) {
      setReport(comando);
      setQuestion("");
      setLastExchange(null);
      return;
    }
    const direta = responderDireto(question.trim());
    if (direta) {
      logAIUI("ui.direct_answer", { questionLength: question.length });
      setReport(direta);
      setHistory(prev => [...prev, { q: question.trim(), a: direta }].slice(-2));
      setLastExchange(null);
      setQuestion("");
      return;
    }
    if (!canUseLocal) {
      logAIUI("ui.submit_blocked", {
        reason: isModelLoading ? "model_loading" : "model_unavailable",
      });
      setReport(statusMessage);
      loadModel();
      return;
    }
    if (!isModelLoaded) {
      logAIUI("ui.submit_blocked", { reason: "model_not_ready" });
      return;
    }

    const meses = mesesCitados(question);
    const targetYear = question.match(/\b\d{4}\b/)?.[0] || String(year);
    const ehMensal = meses.length >= 1 && meses.length <= 2 && question.length <= 80 && !PALAVRAS_ANALISE.test(normalizar(question));
    const conversa = blocoConversa();
    let prompt;
    if (ehMensal) {
      // Contexto enxuto: só os meses citados (rápido, sem depender do cache do ano).
      const mem = memoryToPrompt(memory);
      const relevantMonthData = lancamentosRelevantes(question, { year: targetYear, months: meses });
      if (!relevantMonthData.complete) {
        setReport("Este período contém mais registros do que cabe em uma análise local. Faça uma pergunta mais específica, por exemplo sobre um mês, descrição ou tipo de lançamento.");
        return;
      }
      prompt = `Ano de foco: ${targetYear}\n\n${mem ? `${mem}\n\n` : ""}DADOS FINANCEIROS:\n${montarResumoAnual(meses, targetYear)}\n\nREGISTROS COMPLETOS DO PERÍODO:\n${relevantMonthData.text}\n\n${conversa}PERGUNTA:\n${question}`;
    } else {
      // Prefixo idêntico ao pré-carregado, para reaproveitar o cache do modelo.
      const relevantes = lancamentosRelevantes(question);
      if (!relevantes.complete) {
        setReport("Este conjunto contém mais registros do que cabe em uma análise local. Faça uma pergunta mais específica, por exemplo sobre um ano, mês, descrição ou tipo de lançamento.");
        return;
      }
      prompt = `${prefixoAno(year)}${conversa}PERGUNTA:\n${question}${relevantes.text ? `\n\nREGISTROS MAIS RELEVANTES (todos os anos e categorias; campos originais preservados):\n${relevantes.text}` : ""}`;
    }

    if (prompt.length > 50000) {
      setReport("Seu histórico financeiro excede o limite de contexto de uma única análise. Faça uma pergunta sobre um ano, mês ou assunto mais específico.");
      return;
    }

    pendingQuestionRef.current = question.trim();
    setLastExchange(null);

    setLoading(true);
    setReport("Preparando resposta da IA local...");
    generate(prompt);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <Navigation title="Análise com IA" onBack={() => navigate('/')} />

      <div className="main-content" style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
        <div className="container" style={{ maxWidth: '1000px', margin: '0 auto', display: 'flex', flexDirection: 'column', height: '100%' }}>
          <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div className="card-content" style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
              {!canUseLocal && isDataReady && !isModelLoading && (
                <div style={{ marginBottom: '1rem', fontSize: '0.9rem', color: '#e74c3c' }}>
                  <p>{statusMessage}</p>
                  <button className="btn" onClick={loadModel} disabled={isModelLoading}>
                    <span className="material-icons">refresh</span>
                    Tentar carregar modelo
                  </button>
                </div>
              )}

              {isModelLoading && isDataReady && (
                <div style={{ marginBottom: '1rem' }}>
                  <p style={{ fontSize: '0.85rem', color: '#8898aa', margin: 0 }}>
                    {statusMessage}
                  </p>
                </div>
              )}

              <div id="reportArea" style={{ whiteSpace: 'pre-wrap' }}>{report}</div>
              {lastExchange && !loading && (
                <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', color: '#8898aa' }}>Esta resposta ajudou?</span>
                  <button type="button" className="btn" onClick={registrarAprovacao} aria-label="Resposta boa">👍</button>
                  <button type="button" className="btn" onClick={() => setCorrecting(c => !c)} aria-label="Resposta ruim">👎</button>
                </div>
              )}
              {correcting && lastExchange && (
                <form onSubmit={enviarCorrecao} style={{ marginTop: '0.5rem', display: 'flex', gap: '0.5rem' }}>
                  <input
                    className="ai-input"
                    style={{ flex: 1 }}
                    placeholder="O que estava errado? (ex: Isso é investimento, não despesa)"
                    value={correction}
                    maxLength={200}
                    onChange={e => setCorrection(e.target.value)}
                    autoFocus
                  />
                  <button type="submit" className="btn">Enviar</button>
                </form>
              )}
              <div style={{ marginTop: '1rem' }}>
                <button type="button" className="btn" onClick={() => setMemoryOpen(o => !o)}>
                  <span className="material-icons">memory</span>
                  Memória da IA {hasMemory(memory) ? `(${memory.facts.length + memory.aliases.length + memory.examples.length})` : ""}
                </button>
                {memoryOpen && (
                  <div style={{ marginTop: '0.75rem', fontSize: '0.85rem' }}>
                    <p style={{ color: '#8898aa', marginTop: 0 }}>
                      O que a IA aprendeu com você. Dica: digite "lembre que prefiro respostas curtas" ou "considere ifood como Alimentação" na pergunta.
                    </p>
                    <strong>Fatos e preferências</strong>
                    {memory.facts.length === 0 && <p style={{ color: '#8898aa' }}>Nada ainda.</p>}
                    {memory.facts.map(f => (
                      <div key={f} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', padding: '0.2rem 0' }}>
                        <span>{f}</span>
                        <button type="button" className="btn" aria-label="Apagar fato" onClick={() => atualizarMemoria(m => ({ ...m, facts: m.facts.filter(x => x !== f) }))}>
                          <span className="material-icons">delete</span>
                        </button>
                      </div>
                    ))}
                    <form onSubmit={e => { e.preventDefault(); if (newFact.trim()) { atualizarMemoria(m => addFact(m, newFact)); setNewFact(""); } }} style={{ display: 'flex', gap: '0.5rem', margin: '0.5rem 0' }}>
                      <input className="ai-input" style={{ flex: 1 }} placeholder="Novo fato ou preferência" value={newFact} maxLength={200} onChange={e => setNewFact(e.target.value)} />
                      <button type="submit" className="btn">Adicionar</button>
                    </form>
                    <strong>Categorias</strong>
                    {memory.aliases.length === 0 && <p style={{ color: '#8898aa' }}>Nenhuma ainda.</p>}
                    {memory.aliases.map(a => (
                      <div key={a.term} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', padding: '0.2rem 0' }}>
                        <span>"{a.term}" → {a.category}</span>
                        <button type="button" className="btn" aria-label="Apagar categoria" onClick={() => atualizarMemoria(m => ({ ...m, aliases: m.aliases.filter(x => x.term !== a.term) }))}>
                          <span className="material-icons">delete</span>
                        </button>
                      </div>
                    ))}
                    <form onSubmit={e => { e.preventDefault(); if (newTerm.trim() && newCategory.trim()) { atualizarMemoria(m => addAlias(m, newTerm, newCategory)); setNewTerm(""); setNewCategory(""); } }} style={{ display: 'flex', gap: '0.5rem', margin: '0.5rem 0' }}>
                      <input className="ai-input" style={{ flex: 1 }} placeholder='Descrição contém (ex: ifood)' value={newTerm} maxLength={40} onChange={e => setNewTerm(e.target.value)} />
                      <input className="ai-input" style={{ flex: 1 }} placeholder="Categoria (ex: Alimentação)" value={newCategory} maxLength={40} onChange={e => setNewCategory(e.target.value)} />
                      <button type="submit" className="btn">Adicionar</button>
                    </form>
                    <strong>Respostas aprovadas: {memory.examples.length}</strong>
                    {memory.examples.length > 0 && (
                      <button type="button" className="btn" style={{ marginLeft: '0.5rem' }} onClick={() => atualizarMemoria(m => ({ ...m, examples: [] }))}>Limpar</button>
                    )}
                    {hasMemory(memory) && (
                      <div style={{ marginTop: '0.75rem' }}>
                        <button type="button" className="btn" onClick={() => { if (window.confirm("Apagar toda a memória da IA?")) atualizarMemoria(() => ({ ...EMPTY_MEMORY })); }}>
                          Apagar toda a memória
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div ref={chatEndRef} />
            </div>
            <div className="card-action" style={{ padding: '1rem' }}>
              <form
                className="ai-input-wrapper"
                style={{ margin: 0, width: '100%' }}
                onSubmit={askAI}
              >
                <div className="ai-input-container">
                  <span className="material-icons ai-input-icon">psychology</span>
                  <textarea
                    className="ai-input"
                    placeholder="Ex: Qual o saldo final de Agosto? / Onde gasto mais dinheiro? / Como posso economizar?"
                    value={question}
                    onChange={e => setQuestion(e.target.value)}
                    disabled={loading || !isDataReady || !canUseLocal || isModelLoading}
                    rows="1"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        askAI(e);
                      }
                    }}
                  />
                  <button type="submit" className="btn" disabled={loading || !isDataReady || !canUseLocal || isModelLoading}>
                    <span className="material-icons">send</span>
                  </button>
                </div>
              </form>
              <p style={{ margin: '0.5rem 0 0', fontSize: '0.75rem', color: '#8898aa', textAlign: 'center' }}>Built with Llama</p>
            </div>
          </div>
        </div>
      </div>
      {loading && <AIGenerationModal onCancel={handleCancelGeneration} />}
    </div>
  );
}