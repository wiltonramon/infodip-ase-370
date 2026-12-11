// ==UserScript==
// @name         INFODIP -> Lançar ASE (CAD-ELO)
// @namespace    ramon.tre-ce.automacao
// @version      2.2.0
// @description  Automatiza Extinção de Punibilidade do INFODIP para ASE 370 no CAD-ELO com transferência de complemento, máquina de estados, sincronização AJAX do PrimeFaces e proteção de etapa
// @author       Ramon Machado
// @match        https://infodip.tse.jus.br/infodip/comunicacao/*
// @match        https://cad-elo.tse.jus.br/gestao-historico-eleitor/paginas/lancar-ase-online/lancar-ase1.xhtml*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        unsafeWindow
// @run-at       document-idle
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    // =================================================================
    // CONFIGURAÇÕES
    // =================================================================

    const URL_ASE = 'https://cad-elo.tse.jus.br/gestao-historico-eleitor/paginas/lancar-ase-online/lancar-ase1.xhtml';
    const CODIGO_ASE = '370';
    const TIPO_COMUNICACAO_ALVO = 'Extinção de Punibilidade';

    // Pausa deliberada apenas para conferência visual antes do primeiro clique.
    // Não é usada para sincronizar o AJAX.
    const ATRASO_VISUAL_ANTES_DE_ADICIONAR_MS = 1500;

    const TIMEOUT_ETAPA_MS = 20000;
    const TIMEOUT_OPCAO_ASE_MS = 10000;
    const TEMPO_ESTABILIDADE_AJAX_MS = 450;
    const INTERVALO_FALLBACK_MS = 200;

    const PREFIXO_CHAVE_OPERACAO = 'ramon_ase_operacao_';
    const PARAMETRO_OPERACAO = 'ramonAseOp';

    const ID_LINHA_DATA_INFODIP = 'row_form_processar_comunicacao_dataOcorrencia';
    const ID_CAMPO_COMPLEMENTO_INFODIP = 'complemento';
    const ID_CAMPO_COMPLEMENTO_CADELO = 'form:rolagem:complementoLivre';
    const ID_CAMPO_PROCESSO = 'formPasso1:processo';
    const ID_CAMPO_DATA_CADELO = 'form:rolagem:dataOcorrencia_input';

    const emInfodip = location.hostname === 'infodip.tse.jus.br';
    const emCadElo = location.hostname === 'cad-elo.tse.jus.br';

    const ESTADOS = Object.freeze({
        INICIANDO: 'INICIANDO',
        AGUARDANDO_PROCESSO: 'AGUARDANDO_PROCESSO',
        PROCESSO_PREENCHIDO: 'PROCESSO_PREENCHIDO',
        AGUARDANDO_ADICIONAR: 'AGUARDANDO_ADICIONAR',
        AGUARDANDO_CONTINUAR: 'AGUARDANDO_CONTINUAR',
        AGUARDANDO_ASE: 'AGUARDANDO_ASE',
        SELECIONANDO_ASE: 'SELECIONANDO_ASE',
        ASE_SELECIONADO: 'ASE_SELECIONADO',
        AGUARDANDO_DATA: 'AGUARDANDO_DATA',
        DATA_PREENCHIDA: 'DATA_PREENCHIDA',
        AGUARDANDO_COMPLEMENTO: 'AGUARDANDO_COMPLEMENTO',
        COMPLEMENTO_PREENCHIDO: 'COMPLEMENTO_PREENCHIDO',
        CONCLUIDO: 'CONCLUIDO',
        ERRO: 'ERRO'
    });

    function esperar(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function normalizarTexto(texto) {
        return String(texto || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
    }

    function gerarIdOperacao() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
        }

        return [
            Date.now().toString(36),
            Math.random().toString(36).slice(2, 10),
            Math.random().toString(36).slice(2, 10)
        ].join('-');
    }

    function chaveDaOperacao(idOperacao) {
        return PREFIXO_CHAVE_OPERACAO + idOperacao;
    }

    function lerOperacao(idOperacao) {
        const bruto = GM_getValue(chaveDaOperacao(idOperacao), null);
        if (!bruto) return null;

        try {
            return typeof bruto === 'string' ? JSON.parse(bruto) : bruto;
        } catch (erro) {
            console.warn('[INFODIP->ASE] Operação armazenada inválida:', erro);
            return null;
        }
    }

    function gravarOperacao(idOperacao, operacao) {
        GM_setValue(chaveDaOperacao(idOperacao), JSON.stringify(operacao));
    }

    function atualizarOperacao(idOperacao, alteracoes) {
        const atual = lerOperacao(idOperacao);
        if (!atual) return null;

        const nova = {
            ...atual,
            ...alteracoes,
            atualizadaEm: Date.now()
        };

        gravarOperacao(idOperacao, nova);
        return nova;
    }

    // =================================================================
    // PARTE 1 — INFODIP
    // =================================================================

    if (emInfodip) {
        const REGEX_TITULO = /T[ií]tulo\s+Eleitoral:?\s*([0-9]{11,12})/i;
        const tipoNormalizado = normalizarTexto(TIPO_COMUNICACAO_ALVO);

        function spanEhTipoAlvo(span) {
            return normalizarTexto(span && span.textContent) === tipoNormalizado;
        }

        function contextoContemTipoAlvo(contexto) {
            if (!contexto || typeof contexto.querySelectorAll !== 'function') return false;
            return Array.from(contexto.querySelectorAll('span.fontBlackBold')).some(spanEhTipoAlvo);
        }

        function contextoContemDataOcorrencia(contexto) {
            if (!contexto || typeof contexto.querySelector !== 'function') return false;
            return Boolean(contexto.querySelector(`[id="${ID_LINHA_DATA_INFODIP}"]`));
        }

        function encontrarTodosTitulosNaoTratados() {
            const encontrados = [];

            document.querySelectorAll('span.fontBlack').forEach((span) => {
                if (span.dataset.ramonAseProcessado) return;

                const match = (span.textContent || '').match(REGEX_TITULO);
                if (match) encontrados.push({ span, numero: match[1] });
            });

            return encontrados;
        }

        // Procura o menor ancestral que una título, tipo da comunicação e data.
        // O fallback global só é aceito quando houver uma única associação possível.
        function encontrarContextoDaComunicacao(spanTitulo) {
            let atual = spanTitulo.parentElement;
            let primeiroComTipo = null;

            while (atual && atual !== document.documentElement) {
                if (contextoContemTipoAlvo(atual)) {
                    if (!primeiroComTipo) primeiroComTipo = atual;
                    if (contextoContemDataOcorrencia(atual)) return atual;
                }

                if (atual === document.body) break;
                atual = atual.parentElement;
            }

            if (primeiroComTipo && primeiroComTipo !== document.body) {
                return primeiroComTipo;
            }

            const titulosNaPagina = Array.from(document.querySelectorAll('span.fontBlack'))
                .filter((span) => REGEX_TITULO.test(span.textContent || ''));

            const tiposNaPagina = Array.from(document.querySelectorAll('span.fontBlackBold'))
                .filter(spanEhTipoAlvo);

            if (titulosNaPagina.length === 1 && tiposNaPagina.length === 1) {
                return document.body;
            }

            return null;
        }

        function extrairDataOcorrencia(contexto) {
            if (!contexto || typeof contexto.querySelectorAll !== 'function') return null;

            const linhas = contexto.querySelectorAll(`[id="${ID_LINHA_DATA_INFODIP}"]`);
            for (const linha of linhas) {
                const celulas = linha.querySelectorAll('td');
                if (celulas.length < 2) continue;

                const texto = (celulas[1].textContent || '').trim();
                if (/^\d{2}\/\d{2}\/\d{4}$/.test(texto)) return texto;
            }

            return null;
        }

        function salvarNovaOperacao(numero, data, complemento) {
            const id = gerarIdOperacao();
            const agora = Date.now();

            gravarOperacao(id, {
                titulo: String(numero),
                data: data || null,
                complemento: complemento || null,
                estado: ESTADOS.INICIANDO,
                criadaEm: agora,
                atualizadaEm: agora,
                erro: null
            });

            return id;
        }

        function montarUrlDaOperacao(idOperacao) {
            const url = new URL(URL_ASE);
            const parametrosHash = new URLSearchParams();
            parametrosHash.set(PARAMETRO_OPERACAO, idOperacao);
            url.hash = parametrosHash.toString();
            return url.toString();
        }

        function criarBotaoInline(numero, contexto) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = 'Incluir ASE 370';
            btn.title = 'Copiar título eleitoral (' + numero + ') e abrir Lançar ASE no CAD-ELO';

            Object.assign(btn.style, {
                marginLeft: '8px',
                padding: '2px 8px',
                background: '#1e6b3a',
                color: '#fff',
                border: 'none',
                borderRadius: '4px',
                fontSize: '12px',
                fontWeight: '600',
                cursor: 'pointer',
                verticalAlign: 'middle'
            });

            btn.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();

                const data = extrairDataOcorrencia(contexto);
                // Lê no momento do clique, incluindo alterações feitas pelo usuário.
                const campoComplemento = document.getElementById(ID_CAMPO_COMPLEMENTO_INFODIP);
                const complemento = campoComplemento ? campoComplemento.value : '';
                const idOperacao = salvarNovaOperacao(
                    numero, data, complemento.trim() ? complemento : null
                );
                const urlDestino = montarUrlDaOperacao(idOperacao);

                console.log(
                    '[INFODIP->ASE] Operação criada:',
                    idOperacao,
                    '| Título:',
                    numero,
                    '| Data:',
                    data || 'não encontrada'
                );

                const novaAba = window.open(urlDestino, '_blank');

                if (!novaAba) {
                    GM_deleteValue(chaveDaOperacao(idOperacao));
                    console.warn('[INFODIP->ASE] Nova aba bloqueada. Operação cancelada.');
                    return;
                }

                try {
                    novaAba.opener = null;
                } catch (_) {
                    // Sem impacto funcional.
                }
            });

            return btn;
        }

        function inserirBotoes() {
            encontrarTodosTitulosNaoTratados().forEach(({ span, numero }) => {
                const contexto = encontrarContextoDaComunicacao(span);
                if (!contexto || !contextoContemTipoAlvo(contexto)) return;

                span.dataset.ramonAseProcessado = '1';
                span.insertAdjacentElement('afterend', criarBotaoInline(numero, contexto));
            });
        }

        inserirBotoes();

        let debounceTimer = null;
        const observer = new MutationObserver(() => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(inserirBotoes, 200);
        });

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true
        });
    }

    // =================================================================
    // PARTE 2 — CAD-ELO
    // =================================================================

    if (emCadElo) {
        function obterIdOperacaoDaUrl() {
            const hash = location.hash.replace(/^#/, '');
            if (!hash) return null;

            const parametros = new URLSearchParams(hash);
            return parametros.get(PARAMETRO_OPERACAO);
        }

        function validarOperacao(operacao) {
            if (!operacao || !/^\d{11,12}$/.test(String(operacao.titulo || ''))) return false;
            if (operacao.data && !/^\d{2}\/\d{2}\/\d{4}$/.test(String(operacao.data))) return false;
            if (operacao.complemento != null && typeof operacao.complemento !== 'string') return false;
            return true;
        }

        function removerParametroDaUrl() {
            const parametros = new URLSearchParams(location.hash.replace(/^#/, ''));
            parametros.delete(PARAMETRO_OPERACAO);

            const novoHash = parametros.toString();
            const novaUrl = location.pathname + location.search + (novoHash ? '#' + novoHash : '');
            history.replaceState(null, document.title, novaUrl);
        }

        const idOperacao = obterIdOperacaoDaUrl();
        if (!idOperacao) return;

        let operacao = lerOperacao(idOperacao);
        if (!validarOperacao(operacao)) {
            GM_deleteValue(chaveDaOperacao(idOperacao));
            console.warn('[INFODIP->ASE] Operação inexistente ou inválida. Automação cancelada.');
            return;
        }

        operacao.titulo = String(operacao.titulo);
        operacao.data = operacao.data ? String(operacao.data) : null;

        // -------------------------------------------------------------
        // INDICADOR VISUAL
        // -------------------------------------------------------------

        function criarIndicador() {
            const painel = document.createElement('div');
            painel.id = 'ramon-ase-status';
            painel.setAttribute('role', 'status');
            painel.setAttribute('aria-live', 'polite');

            Object.assign(painel.style, {
                position: 'fixed',
                right: '16px',
                bottom: '16px',
                zIndex: '2147483647',
                width: '285px',
                boxSizing: 'border-box',
                padding: '11px 13px',
                border: '1px solid rgba(0,0,0,.18)',
                borderRadius: '7px',
                background: '#fff',
                color: '#222',
                boxShadow: '0 4px 16px rgba(0,0,0,.18)',
                fontFamily: 'Arial, sans-serif',
                fontSize: '12px',
                lineHeight: '1.4'
            });

            const titulo = document.createElement('div');
            titulo.textContent = 'INFODIP → ASE';
            Object.assign(titulo.style, {
                fontWeight: '700',
                marginBottom: '5px'
            });

            const mensagem = document.createElement('div');
            mensagem.textContent = 'Iniciando automação...';

            painel.append(titulo, mensagem);
            document.body.appendChild(painel);

            return {
                atualizar(texto, tipo = 'normal') {
                    mensagem.textContent = texto;
                    painel.style.borderColor = tipo === 'erro'
                        ? '#b42318'
                        : tipo === 'sucesso'
                            ? '#1e6b3a'
                            : 'rgba(0,0,0,.18)';
                },
                removerDepois(ms) {
                    setTimeout(() => painel.remove(), ms);
                }
            };
        }

        const indicador = criarIndicador();

        function transicionar(estado, mensagem) {
            operacao = atualizarOperacao(idOperacao, {
                estado,
                erro: estado === ESTADOS.ERRO ? (mensagem || 'Erro não especificado') : null
            }) || operacao;

            if (mensagem) indicador.atualizar(mensagem, estado === ESTADOS.ERRO ? 'erro' : 'normal');
            console.log('[INFODIP->ASE]', estado, mensagem || '');
        }

        function concluirOperacao() {
            atualizarOperacao(idOperacao, {
                estado: ESTADOS.CONCLUIDO,
                erro: null,
                concluidaEm: Date.now()
            });

            indicador.atualizar('✓ Automação concluída. Confira os dados antes de finalizar o lançamento.', 'sucesso');
            console.log('[INFODIP->ASE] Operação concluída:', idOperacao);

            GM_deleteValue(chaveDaOperacao(idOperacao));
            removerParametroDaUrl();
            indicador.removerDepois(8000);
        }

        function falhar(mensagem, erro) {
            transicionar(ESTADOS.ERRO, '⚠ ' + mensagem);
            if (erro) console.error('[INFODIP->ASE]', mensagem, erro);
            else console.warn('[INFODIP->ASE]', mensagem);
        }

        // -------------------------------------------------------------
        // MONITOR AJAX DO PRIMEFACES
        // -------------------------------------------------------------

        function criarMonitorAjax() {
            const pagina = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
            const ouvintes = new Set();
            const namespace = '.ramonAse_' + idOperacao.replace(/[^a-zA-Z0-9]/g, '');
            let sequencia = 0;
            let ultimaAtividadeEm = 0;
            let disponivel = false;
            let jq = null;

            function sinalizar(tipo, detalhes) {
                sequencia += 1;
                ultimaAtividadeEm = Date.now();

                const evento = {
                    tipo,
                    sequencia,
                    em: ultimaAtividadeEm,
                    detalhes: detalhes || null
                };

                ouvintes.forEach((fn) => {
                    try {
                        fn(evento);
                    } catch (erro) {
                        console.warn('[INFODIP->ASE] Erro em ouvinte AJAX:', erro);
                    }
                });
            }

            try {
                jq = pagina.jQuery || pagina.$ || null;

                if (jq && typeof jq === 'function') {
                    const doc = jq(pagina.document);

                    doc.on('pfAjaxStart' + namespace, (_ev, xhr, settings) => {
                        sinalizar('pfAjaxStart', { xhr, settings });
                    });
                    doc.on('pfAjaxSuccess' + namespace, (_ev, xhr, settings) => {
                        sinalizar('pfAjaxSuccess', { xhr, settings });
                    });
                    doc.on('pfAjaxError' + namespace, (_ev, xhr, settings, error) => {
                        sinalizar('pfAjaxError', { xhr, settings, error });
                    });
                    doc.on('pfAjaxComplete' + namespace, (_ev, xhr, settings) => {
                        sinalizar('pfAjaxComplete', { xhr, settings });
                    });

                    // Fallback para versões/telas que façam AJAX via jQuery sem
                    // emitir o evento global específico do PrimeFaces.
                    doc.on('ajaxComplete' + namespace, (_ev, xhr, settings) => {
                        sinalizar('ajaxComplete', { xhr, settings });
                    });
                    doc.on('ajaxStop' + namespace, () => {
                        sinalizar('ajaxStop');
                    });

                    disponivel = true;
                }
            } catch (erro) {
                console.warn('[INFODIP->ASE] Eventos AJAX do PrimeFaces indisponíveis; usando fallback DOM.', erro);
            }

            function filaPrimeFacesVazia() {
                try {
                    const pf = pagina.PrimeFaces;
                    const queue = pf && pf.ajax && pf.ajax.Queue;
                    if (!queue) return true;

                    const semAgendados = typeof queue.isEmpty === 'function' ? queue.isEmpty() : true;
                    const semXhrs = !Array.isArray(queue.xhrs) || queue.xhrs.length === 0;
                    return semAgendados && semXhrs;
                } catch (_) {
                    return true;
                }
            }

            function isIdle() {
                return filaPrimeFacesVazia();
            }

            function onSignal(fn) {
                ouvintes.add(fn);
                return () => ouvintes.delete(fn);
            }

            function snapshot() {
                return {
                    sequencia,
                    ultimaAtividadeEm
                };
            }

            function destruir() {
                try {
                    if (jq && typeof jq === 'function') {
                        jq(pagina.document).off(namespace);
                    }
                } catch (_) {
                    // Sem impacto no fluxo.
                }
                ouvintes.clear();
            }

            return {
                disponivel,
                isIdle,
                onSignal,
                snapshot,
                destruir
            };
        }

        const monitorAjax = criarMonitorAjax();
        console.log(
            '[INFODIP->ASE] Monitor AJAX PrimeFaces:',
            monitorAjax.disponivel ? 'ativo' : 'fallback DOM'
        );

        // Travas da execução atual. Elas impedem que um botão "Continuar"
        // que já esteja visível no passo inicial faça a máquina de estados
        // pular o preenchimento do título e o clique em "Adicionar".
        let tituloConfirmadoNestaExecucao = false;
        let adicionarAcionadoNestaExecucao = false;

        // -------------------------------------------------------------
        // HELPERS DE DOM / SINCRONIZAÇÃO
        // -------------------------------------------------------------

        function elementoVisivel(elemento) {
            if (!elemento || !elemento.isConnected) return false;

            const estilo = window.getComputedStyle(elemento);
            if (
                estilo.display === 'none' ||
                estilo.visibility === 'hidden' ||
                estilo.visibility === 'collapse'
            ) {
                return false;
            }

            return elemento.getClientRects().length > 0;
        }

        function elementoHabilitado(elemento) {
            if (!elemento) return false;
            if (elemento.disabled) return false;
            if (elemento.getAttribute('aria-disabled') === 'true') return false;
            if (elemento.classList && elemento.classList.contains('ui-state-disabled')) return false;
            return true;
        }

        function definirValorNativo(campo, valor) {
            const descritor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
            const setter = descritor && descritor.set;

            if (setter) setter.call(campo, valor);
            else campo.value = valor;

            campo.dispatchEvent(new Event('input', { bubbles: true }));
            campo.dispatchEvent(new Event('keyup', { bubbles: true }));
            campo.dispatchEvent(new Event('change', { bubbles: true }));
        }

        // Aguarda uma condição usando, nessa ordem:
        // 1) teste imediato;
        // 2) sinais AJAX do PrimeFaces/jQuery;
        // 3) MutationObserver;
        // 4) polling leve como último fallback.
        function aguardarCondicao(testar, opcoes = {}) {
            const timeoutMs = opcoes.timeoutMs || TIMEOUT_ETAPA_MS;

            return new Promise((resolve) => {
                let encerrado = false;
                let observer = null;
                let timeoutTimer = null;
                let pollTimer = null;
                let removerOuvinteAjax = null;

                function finalizar(valor) {
                    if (encerrado) return;
                    encerrado = true;

                    if (observer) observer.disconnect();
                    if (timeoutTimer) clearTimeout(timeoutTimer);
                    if (pollTimer) clearInterval(pollTimer);
                    if (removerOuvinteAjax) removerOuvinteAjax();

                    resolve(valor || null);
                }

                function tentar() {
                    if (encerrado) return;

                    try {
                        const resultado = testar();
                        if (resultado) finalizar(resultado);
                    } catch (erro) {
                        console.warn('[INFODIP->ASE] Erro temporário ao avaliar condição:', erro);
                    }
                }

                tentar();
                if (encerrado) return;

                removerOuvinteAjax = monitorAjax.onSignal(tentar);

                observer = new MutationObserver(tentar);
                observer.observe(document.documentElement, {
                    childList: true,
                    subtree: true,
                    attributes: true,
                    attributeFilter: ['class', 'style', 'disabled', 'aria-disabled', 'value']
                });

                pollTimer = setInterval(tentar, INTERVALO_FALLBACK_MS);
                timeoutTimer = setTimeout(() => finalizar(null), timeoutMs);

                tentar();
            });
        }

        async function aguardarEstabilidadeAjax(timeoutMs = TIMEOUT_ETAPA_MS) {
            const inicio = Date.now();
            let ultimoSnapshot = monitorAjax.snapshot();
            let estavelDesde = Date.now();

            while (Date.now() - inicio < timeoutMs) {
                const atual = monitorAjax.snapshot();
                const filaVazia = monitorAjax.isIdle();

                if (atual.sequencia !== ultimoSnapshot.sequencia) {
                    ultimoSnapshot = atual;
                    estavelDesde = Date.now();
                }

                // Se ainda houver requisição agendada ou XHR em andamento,
                // a janela de estabilidade só começa depois que a fila esvaziar.
                if (!filaVazia) {
                    estavelDesde = Date.now();
                }

                if (
                    filaVazia &&
                    Date.now() - estavelDesde >= TEMPO_ESTABILIDADE_AJAX_MS
                ) {
                    return true;
                }

                await esperar(100);
            }

            return monitorAjax.isIdle();
        }

        // Depois de uma ação que pode disparar AJAX, aguarda primeiro
        // algum sinal real de atividade. Se os eventos do PrimeFaces não
        // estiverem acessíveis nessa tela, cai para uma pequena espera e para
        // a verificação de estabilidade já existente.
        async function aguardarAjaxAposAcao(marcoSequencia, timeoutAtividadeMs = 1800) {
            const inicio = Date.now();
            let houveAtividade = false;

            while (Date.now() - inicio < timeoutAtividadeMs) {
                const atual = monitorAjax.snapshot();

                if (atual.sequencia > marcoSequencia || !monitorAjax.isIdle()) {
                    houveAtividade = true;
                    break;
                }

                await esperar(75);
            }

            if (!houveAtividade) {
                // Fallback para telas/versões em que o evento AJAX global não
                // chega ao userscript. Não usamos esse tempo para concluir a
                // etapa, apenas para dar oportunidade ao DOM de reagir.
                await esperar(250);
            }

            return aguardarEstabilidadeAjax(8000);
        }

        function encontrarBotaoPorTexto(texto, raiz = document) {
            const spans = raiz.querySelectorAll('span.ui-button-text');

            for (const span of spans) {
                if ((span.textContent || '').trim() !== texto) continue;

                const clicavel = span.closest('button, a, [role="button"]') || span.parentElement;
                if (elementoVisivel(clicavel) && elementoHabilitado(clicavel)) {
                    return clicavel;
                }
            }

            return null;
        }

        function encontrarCampoProcesso() {
            const campo = document.getElementById(ID_CAMPO_PROCESSO);
            return campo && elementoVisivel(campo) && elementoHabilitado(campo) ? campo : null;
        }

        function encontrarBotaoAdicionar() {
            const campo = encontrarCampoProcesso();
            const formulario = campo && campo.closest('form');

            return (
                (formulario && encontrarBotaoPorTexto('Adicionar', formulario)) ||
                encontrarBotaoPorTexto('Adicionar')
            );
        }

        function encontrarBotaoContinuar() {
            return encontrarBotaoPorTexto('Continuar');
        }

        function encontrarRotuloASE() {
            const rotulos = document.querySelectorAll('label[id$=":ase_label"]');

            for (const rotulo of rotulos) {
                if (elementoVisivel(rotulo) && elementoHabilitado(rotulo)) return rotulo;
            }

            return null;
        }

        function obterPainelDoASE(rotulo) {
            if (!rotulo || !rotulo.id || !rotulo.id.endsWith('_label')) return null;
            const idBase = rotulo.id.slice(0, -'_label'.length);
            return document.getElementById(idBase + '_panel');
        }

        function obterInputDoASE(rotulo) {
            if (!rotulo || !rotulo.id || !rotulo.id.endsWith('_label')) return null;
            const idBase = rotulo.id.slice(0, -'_label'.length);
            return document.getElementById(idBase + '_input');
        }

        function textoComecaComCodigoASE(texto, codigo) {
            const normalizado = String(texto || '').trim();
            return normalizado === codigo ||
                normalizado.startsWith(codigo + ' -') ||
                normalizado.startsWith(codigo + '-');
        }

        function aseEstaSelecionado(codigo, rotulo = encontrarRotuloASE()) {
            if (!rotulo) return false;

            if (textoComecaComCodigoASE(rotulo.textContent, codigo)) return true;

            const input = obterInputDoASE(rotulo);
            if (!input) return false;

            if (String(input.value || '').trim() === codigo) return true;

            if (input.tagName === 'SELECT') {
                const option = input.options && input.options[input.selectedIndex];
                if (option && textoComecaComCodigoASE(option.textContent, codigo)) return true;
            }

            return false;
        }

        function encontrarOpcaoASE(codigo, rotulo) {
            const painel = obterPainelDoASE(rotulo);
            const raizes = painel ? [painel] : [document];

            for (const raiz of raizes) {
                const itens = raiz.querySelectorAll('li.ui-selectonemenu-item');

                for (const li of itens) {
                    if (!elementoVisivel(li) || !elementoHabilitado(li)) continue;

                    const texto = (li.dataset.label || li.textContent || '').trim();
                    if (textoComecaComCodigoASE(texto, codigo)) return li;
                }
            }

            return null;
        }

        function encontrarCampoData() {
            const campo = document.getElementById(ID_CAMPO_DATA_CADELO);
            return campo && elementoVisivel(campo) && elementoHabilitado(campo) ? campo : null;
        }

        // -------------------------------------------------------------
        // ETAPAS DA MÁQUINA DE ESTADOS
        // -------------------------------------------------------------

        async function garantirTituloPreenchido() {
            transicionar(ESTADOS.AGUARDANDO_PROCESSO, 'Aguardando campo do título eleitoral...');

            const campo = await aguardarCondicao(encontrarCampoProcesso);
            if (!campo) return false;

            if (String(campo.value || '').trim() !== operacao.titulo) {
                definirValorNativo(campo, operacao.titulo);
            }

            const confirmado = await aguardarCondicao(() => {
                const atual = encontrarCampoProcesso();
                return atual && String(atual.value || '').trim() === operacao.titulo ? atual : null;
            }, { timeoutMs: 5000 });

            if (!confirmado) return false;

            tituloConfirmadoNestaExecucao = true;
            transicionar(ESTADOS.PROCESSO_PREENCHIDO, '✓ Título eleitoral preenchido e confirmado.');
            return true;
        }

        async function clicarAdicionar() {
            transicionar(ESTADOS.AGUARDANDO_ADICIONAR, 'Aguardando botão Adicionar...');

            // Proteção importante: nunca avançar a etapa inicial sem ter
            // confirmado o título nesta execução.
            if (!tituloConfirmadoNestaExecucao) {
                console.warn('[INFODIP->ASE] Clique em Adicionar bloqueado: título ainda não confirmado.');
                return null;
            }

            const botao = await aguardarCondicao(encontrarBotaoAdicionar);
            if (!botao) return null;

            // Pausa visual mantida do fluxo anterior.
            await esperar(ATRASO_VISUAL_ANTES_DE_ADICIONAR_MS);

            // Confirma novamente o valor imediatamente antes do clique.
            const campoAtual = encontrarCampoProcesso();
            if (!campoAtual || String(campoAtual.value || '').trim() !== operacao.titulo) {
                console.warn('[INFODIP->ASE] Clique em Adicionar bloqueado: o título deixou de estar confirmado.');
                return null;
            }

            const botaoAtual = encontrarBotaoAdicionar();
            if (!botaoAtual) return null;

            const marcoAjax = monitorAjax.snapshot().sequencia;
            botaoAtual.click();
            adicionarAcionadoNestaExecucao = true;
            console.log('[INFODIP->ASE] Clique em Adicionar. Marco AJAX:', marcoAjax);

            return marcoAjax;
        }

        async function aguardarContinuar(marcoAjaxAdicionar) {
            transicionar(ESTADOS.AGUARDANDO_CONTINUAR, 'Aguardando resposta do ELO após Adicionar...');

            await aguardarAjaxAposAcao(marcoAjaxAdicionar);

            const botao = await aguardarCondicao(encontrarBotaoContinuar);
            if (!botao) return null;

            indicador.atualizar('✓ Eleitor adicionado.');
            return encontrarBotaoContinuar() || botao;
        }

        async function clicarContinuar(botaoRecebido) {
            // Se o campo do processo ainda está na tela e esta execução não
            // acionou "Adicionar", estamos no passo inicial. Nesse caso, um
            // eventual botão "Continuar" não pode ser usado para inferir que
            // a etapa do título já foi concluída.
            if (encontrarCampoProcesso() && !adicionarAcionadoNestaExecucao) {
                console.warn('[INFODIP->ASE] Continuar bloqueado: passo inicial ainda está ativo.');
                return null;
            }

            const botao = encontrarBotaoContinuar() || botaoRecebido;
            if (!botao || !elementoVisivel(botao) || !elementoHabilitado(botao)) return null;

            const marcoAjax = monitorAjax.snapshot().sequencia;
            botao.click();
            indicador.atualizar('Aguardando etapa do ASE...');
            return marcoAjax;
        }

        async function aguardarComboASE(marcoAjaxContinuar = null) {
            transicionar(ESTADOS.AGUARDANDO_ASE, 'Aguardando campo do ASE...');

            if (marcoAjaxContinuar !== null) {
                await aguardarAjaxAposAcao(marcoAjaxContinuar);
            }

            const rotulo = await aguardarCondicao(encontrarRotuloASE);
            if (!rotulo) return null;

            await aguardarEstabilidadeAjax(5000);
            return encontrarRotuloASE() || rotulo;
        }

        async function selecionarASE(codigo, rotuloRecebido) {
            let rotulo = encontrarRotuloASE() || rotuloRecebido;
            if (!rotulo) return false;

            if (aseEstaSelecionado(codigo, rotulo)) {
                transicionar(ESTADOS.ASE_SELECIONADO, `✓ ASE ${codigo} já está selecionado.`);
                return true;
            }

            transicionar(ESTADOS.SELECIONANDO_ASE, `Selecionando ASE ${codigo}...`);

            rotulo.click();

            const opcao = await aguardarCondicao(
                () => encontrarOpcaoASE(codigo, encontrarRotuloASE() || rotulo),
                { timeoutMs: TIMEOUT_OPCAO_ASE_MS }
            );

            if (!opcao) return false;

            opcao.click();

            const confirmado = await aguardarCondicao(() => {
                const atual = encontrarRotuloASE();
                return atual && aseEstaSelecionado(codigo, atual) ? atual : null;
            });

            if (!confirmado) return false;

            // Aqui a sincronização é feita pelo estado da interface + fila AJAX,
            // e não por um atraso fixo de 2 segundos.
            await aguardarEstabilidadeAjax(8000);

            transicionar(ESTADOS.ASE_SELECIONADO, `✓ ASE ${codigo} selecionado.`);
            return true;
        }

        async function preencherDataOcorrencia(valor) {
            if (!valor) {
                transicionar(ESTADOS.DATA_PREENCHIDA, 'Comunicação sem Data da Ocorrência. Etapa ignorada.');
                return true;
            }

            transicionar(ESTADOS.AGUARDANDO_DATA, 'Aguardando Data da Ocorrência...');

            const campo = await aguardarCondicao(encontrarCampoData);
            if (!campo) return false;

            definirValorNativo(campo, valor);

            // Se o change disparar outro AJAX e o PrimeFaces re-renderizar o
            // input, reaplica o valor até a fila ficar estável.
            const inicio = Date.now();

            while (Date.now() - inicio < TIMEOUT_ETAPA_MS) {
                const atual = encontrarCampoData();

                if (atual && String(atual.value || '').trim() !== valor) {
                    definirValorNativo(atual, valor);
                }

                const estavel = await aguardarEstabilidadeAjax(1800);
                const final = encontrarCampoData();

                if (
                    estavel &&
                    final &&
                    String(final.value || '').trim() === valor
                ) {
                    transicionar(ESTADOS.DATA_PREENCHIDA, '✓ Data da Ocorrência preenchida.');
                    return true;
                }

                await esperar(150);
            }

            return false;
        }

        async function preencherComplemento(valor) {
            // Operações antigas e complementos vazios mantêm o fluxo original.
            // Não limpa nem altera o campo do ELO quando não há texto na origem.
            if (!valor || !valor.trim()) return true;

            transicionar(ESTADOS.AGUARDANDO_COMPLEMENTO, 'Aguardando campo de complemento...');

            function encontrarCampoComplemento() {
                const campo = document.getElementById(ID_CAMPO_COMPLEMENTO_CADELO);
                return campo && elementoVisivel(campo) && elementoHabilitado(campo) && !campo.readOnly
                    ? campo : null;
            }

            const campo = await aguardarCondicao(encontrarCampoComplemento);
            if (!campo) return false;

            // Evita cortar silenciosamente o conteúdo caso o limite seja alterado.
            if (campo.maxLength >= 0 && valor.length > campo.maxLength) return false;

            definirValorNativo(campo, valor);
            const inicio = Date.now();

            while (Date.now() - inicio < TIMEOUT_ETAPA_MS) {
                const atual = encontrarCampoComplemento();
                if (atual && atual.value !== valor) {
                    definirValorNativo(atual, valor);
                }

                const estavel = await aguardarEstabilidadeAjax(1800);
                const final = encontrarCampoComplemento();
                if (estavel && final && final.value === valor) {
                    transicionar(ESTADOS.COMPLEMENTO_PREENCHIDO, '✓ Complemento preenchido e confirmado.');
                    return true;
                }

                await esperar(150);
            }

            return false;
        }

        // Determina a etapa visível mais avançada. Isso permite recuperar uma
        // operação se houver refresh ou se a tela já tiver avançado antes de o
        // userscript terminar de inicializar.
        function detectarEtapaAtual() {
            // O ASE continua tendo prioridade por ser uma etapa posterior.
            const rotuloASE = encontrarRotuloASE();
            if (rotuloASE) {
                return aseEstaSelecionado(CODIGO_ASE, rotuloASE)
                    ? 'ASE_SELECIONADO'
                    : 'ASE';
            }

            // CORREÇÃO v2.1: se o campo do processo/título está visível, esta
            // é a etapa inicial, mesmo que exista também um botão "Continuar"
            // visível na página. Na v2.0 a ordem inversa fazia o fluxo pular o
            // preenchimento do título em algumas telas do CAD-ELO.
            const processo = encontrarCampoProcesso();
            if (processo) return 'PROCESSO';

            const continuar = encontrarBotaoContinuar();
            if (continuar) return 'CONTINUAR';

            return 'DESCONHECIDA';
        }

        async function executarFluxo() {
            try {
                transicionar(ESTADOS.INICIANDO, 'Identificando a etapa atual do CAD-ELO...');

                // Dá ao DOM a oportunidade de terminar o primeiro desenho.
                await aguardarEstabilidadeAjax(3000);

                let etapa = detectarEtapaAtual();

                if (etapa === 'DESCONHECIDA') {
                    await aguardarCondicao(() => {
                        const atual = detectarEtapaAtual();
                        return atual !== 'DESCONHECIDA' ? atual : null;
                    });
                    etapa = detectarEtapaAtual();
                }

                let marcoAjaxContinuar = null;

                // Etapa 1: título + Adicionar, somente se ainda estivermos no passo 1.
                if (etapa === 'PROCESSO') {
                    indicador.atualizar('Campo do título localizado. Preenchendo...');

                    const tituloOk = await garantirTituloPreenchido();
                    if (!tituloOk) {
                        falhar('Não foi possível preencher ou confirmar o título eleitoral.');
                        return;
                    }

                    const marcoAjaxAdicionar = await clicarAdicionar();
                    if (marcoAjaxAdicionar === null) {
                        falhar('Botão "Adicionar" não foi encontrado ou o título deixou de estar confirmado.');
                        return;
                    }

                    const botaoContinuar = await aguardarContinuar(marcoAjaxAdicionar);
                    if (!botaoContinuar) {
                        falhar('O CAD-ELO não apresentou o botão "Continuar" após adicionar o eleitor.');
                        return;
                    }

                    marcoAjaxContinuar = await clicarContinuar(botaoContinuar);
                    if (marcoAjaxContinuar === null) {
                        falhar('Não foi possível acionar o botão "Continuar".');
                        return;
                    }
                } else if (etapa === 'CONTINUAR') {
                    // Só chega aqui quando o campo do processo NÃO está visível.
                    // Isso permite retomar uma operação após refresh sem repetir
                    // o passo inicial.
                    indicador.atualizar('Retomando automação na etapa Continuar...');
                    marcoAjaxContinuar = await clicarContinuar(encontrarBotaoContinuar());
                    if (marcoAjaxContinuar === null) {
                        falhar('Não foi possível retomar pelo botão "Continuar".');
                        return;
                    }
                }

                // Etapa 2: combo ASE.
                const rotuloASE = await aguardarComboASE(marcoAjaxContinuar);
                if (!rotuloASE) {
                    falhar('O campo de ASE não apareceu após avançar a tela.');
                    return;
                }

                const aseOk = await selecionarASE(CODIGO_ASE, rotuloASE);
                if (!aseOk) {
                    falhar(`Não foi possível selecionar ou confirmar o ASE ${CODIGO_ASE}.`);
                    return;
                }

                // Etapa 3: Data da Ocorrência.
                const dataOk = await preencherDataOcorrencia(operacao.data);
                if (!dataOk) {
                    falhar('Não foi possível preencher e confirmar a Data da Ocorrência.');
                    return;
                }

                // Etapa 4: complemento, somente depois da Data da Ocorrência.
                const complementoOk = await preencherComplemento(operacao.complemento);
                if (!complementoOk) {
                    falhar('Não foi possível preencher e confirmar o complemento. Confira o campo e seu limite de caracteres.');
                    return;
                }

                concluirOperacao();
            } catch (erro) {
                falhar('Erro inesperado durante a automação. A operação foi mantida para nova tentativa.', erro);
            }
        }

        window.addEventListener('beforeunload', () => {
            monitorAjax.destruir();
        }, { once: true });

        executarFluxo();
    }
})();
