// ==UserScript==
// @name         INFODIP - Lançar ASE 370
// @namespace    ramon.tre-ce.automacao
// @version      2.4.1
// @description  Auxilia o lançamento do ASE 370 no ELO22 a partir de comunicações de Extinção de Punibilidade do INFODIP, com transferência de dados, seleção do Motivo/Forma e conferência final pelo usuário.
// @author       Ramon Machado
// @match        https://infodip.tse.jus.br/infodip/comunicacao/*
// @match        https://cad-elo.tse.jus.br/gestao-historico-eleitor/paginas/lancar-ase-online/lancar-ase1.xhtml*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_listValues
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
    const MOTIVO_ALVO = '1 - EXTINÇÃO DA CAUSA DE RESTRIÇÃO';

    const TEMPOS = Object.freeze({
        ETAPA: 20000,
        OPCAO_MENU: 10000,
        ESTABILIDADE_AJAX: 150,
        ESTABILIDADE_SEM_SINAL: 450,
        POLLING_DOM: 200,
        POLLING_AJAX: 50,
        ESTABILIDADE_APOS_ACAO: 8000,
        INICIALIZACAO: 3000,
        DEBOUNCE_INFODIP: 200,
        REAPLICAR_CAMPO: 150,
        AVISO_SUCESSO: 8000,
        VALIDADE_OPERACAO: 60 * 60 * 1000
    });

    const PREFIXO_CHAVE_OPERACAO = 'ramon_ase_operacao_';
    const PARAMETRO_OPERACAO = 'ramonAseOp';

    const ID_LINHA_DATA_INFODIP = 'row_form_processar_comunicacao_dataOcorrencia';
    const ID_CAMPO_COMPLEMENTO_INFODIP = 'complemento';
    const ID_CAMPO_COMPLEMENTO_ELO22 = 'form:rolagem:complementoLivre';
    const ID_CAMPO_PROCESSO = 'formPasso1:processo';
    const ID_TABELA_ELEITORES = 'formPasso1:tabelaEleitores';
    const ID_CAMPO_DATA_ELO22 = 'form:rolagem:dataOcorrencia_input';
    const ID_CAMPO_MOTIVO_ELO22 = 'form:rolagem:motivo';
    const ID_OPCAO_MOTIVO_ELO22 = ID_CAMPO_MOTIVO_ELO22 + '_1';

    const emInfodip = location.hostname === 'infodip.tse.jus.br';
    const emElo22 = location.hostname === 'cad-elo.tse.jus.br';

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
        AGUARDANDO_MOTIVO: 'AGUARDANDO_MOTIVO',
        SELECIONANDO_MOTIVO: 'SELECIONANDO_MOTIVO',
        MOTIVO_SELECIONADO: 'MOTIVO_SELECIONADO',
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

    function tituloValido(valor) {
        return typeof valor === 'string' && /^\d{11,12}$/.test(valor);
    }

    function dataValida(valor) {
        if (typeof valor !== 'string' || !/^\d{2}\/\d{2}\/\d{4}$/.test(valor)) return false;
        const [dia, mes, ano] = valor.split('/').map(Number);
        if (ano < 1 || mes < 1 || mes > 12 || dia < 1) return false;
        const bissexto = ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0);
        const dias = [31, bissexto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        return dia <= dias[mes - 1];
    }

    function idOperacaoValido(id) {
        return typeof id === 'string' && /^[a-zA-Z0-9-]{8,100}$/.test(id);
    }

    function validarOperacao(operacao, agora = Date.now()) {
        return Boolean(operacao && tituloValido(operacao.titulo) && dataValida(operacao.data) &&
            (operacao.complemento == null || typeof operacao.complemento === 'string') &&
            Number.isFinite(operacao.criadaEm) && operacao.criadaEm <= agora &&
            agora - operacao.criadaEm < TEMPOS.VALIDADE_OPERACAO);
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

    function excluirOperacao(idOperacao) {
        GM_deleteValue(chaveDaOperacao(idOperacao));
    }

    function limparOperacoesExpiradas() {
        if (typeof GM_listValues !== 'function') return;
        try {
            for (const chave of GM_listValues()) {
                if (!chave.startsWith(PREFIXO_CHAVE_OPERACAO)) continue;
                const id = chave.slice(PREFIXO_CHAVE_OPERACAO.length);
                if (!idOperacaoValido(id) || !validarOperacao(lerOperacao(id))) GM_deleteValue(chave);
            }
        } catch (erro) {
            console.warn('[INFODIP->ASE] Não foi possível limpar operações expiradas.', erro);
        }
    }

    limparOperacoesExpiradas();

    // =================================================================
    // PARTE 1 — INFODIP
    // =================================================================

    if (emInfodip) {
        const REGEX_TITULO = /T[ií]tulo\s+Eleitoral:?\s*([0-9]{11,12})(?!\d)/i;
        const tipoNormalizado = normalizarTexto(TIPO_COMUNICACAO_ALVO);

        function spanEhTipoAlvo(span) {
            return normalizarTexto(span && span.textContent) === tipoNormalizado;
        }

        function listarTitulos(contexto) {
            return Array.from(contexto.querySelectorAll('span.fontBlack'))
                .map((span) => ({ span, numero: (span.textContent || '').match(REGEX_TITULO)?.[1] }))
                .filter(({ span }) => /T[ií]tulo\s+Eleitoral/i.test(span.textContent || ''));
        }

        // Mantém título, tipo, data e complemento no mesmo contexto. Não amplia
        // a busca depois de encontrar outra associação possível.
        function encontrarContextoDaComunicacao(spanTitulo) {
            let atual = spanTitulo.parentElement;
            let candidato = null;
            let candidatoComData = false;

            while (atual && atual !== document.documentElement) {
                const titulos = listarTitulos(atual);
                const tipos = Array.from(atual.querySelectorAll('span.fontBlackBold')).filter(spanEhTipoAlvo);
                const linhasData = atual.querySelectorAll(`[id="${ID_LINHA_DATA_INFODIP}"]`);
                const camposComplemento = atual.querySelectorAll(`[id="${ID_CAMPO_COMPLEMENTO_INFODIP}"]`);

                if (titulos.length !== 1 || titulos[0].span !== spanTitulo || !tituloValido(titulos[0].numero) ||
                    tipos.length > 1 || linhasData.length > 1 || camposComplemento.length > 1) break;

                if (tipos.length === 1) {
                    if (linhasData.length === 1) {
                        if (!candidatoComData) {
                            candidato = atual;
                            candidatoComData = true;
                        }
                        if (camposComplemento.length === 1) return atual;
                    } else if (!candidato) {
                        candidato = atual;
                    }
                }

                if (atual === document.body) break;
                atual = atual.parentElement;
            }

            return candidato;
        }

        function extrairDataOcorrencia(contexto) {
            if (!contexto || typeof contexto.querySelectorAll !== 'function') return null;

            const linhas = contexto.querySelectorAll(`[id="${ID_LINHA_DATA_INFODIP}"]`);
            if (linhas.length !== 1) return null;
            const celulas = linhas[0].querySelectorAll('td');
            const texto = (celulas[1]?.textContent || '').trim();
            return dataValida(texto) ? texto : null;
        }

        function extrairDadosDaComunicacao(spanTitulo) {
            const contexto = encontrarContextoDaComunicacao(spanTitulo);
            if (!contexto) return null;
            const titulo = (spanTitulo.textContent || '').match(REGEX_TITULO)?.[1];
            const data = extrairDataOcorrencia(contexto);
            const campo = contexto.querySelector(`[id="${ID_CAMPO_COMPLEMENTO_INFODIP}"]`);
            const complemento = typeof campo?.value === 'string' ? campo.value : '';
            return { titulo, data, complemento: complemento.trim() ? complemento : null };
        }

        function salvarNovaOperacao(dados) {
            const id = gerarIdOperacao();
            gravarOperacao(id, { ...dados, criadaEm: Date.now() });
            return id;
        }

        function montarUrlDaOperacao(idOperacao) {
            const url = new URL(URL_ASE);
            const parametrosHash = new URLSearchParams();
            parametrosHash.set(PARAMETRO_OPERACAO, idOperacao);
            url.hash = parametrosHash.toString();
            return url.toString();
        }

        function criarBotaoInline(spanTitulo) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = 'Incluir ASE 370';
            btn.title = 'Antes do primeiro uso, abra o gerenciador de ASE na barra de menus do ELO22:\nControle → ASE → Gerenciar ASE.\nDepois disso, a automação estará pronta para uso.';
            btn.dataset.ramonAseBotao = '1';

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

                let idOperacao = null;
                try {
                    // Revalida os dados no clique, inclusive após renderizações AJAX.
                    const dados = extrairDadosDaComunicacao(spanTitulo);
                    if (!spanTitulo.isConnected || !dados || !tituloValido(dados.titulo) || !dataValida(dados.data)) {
                        window.alert('Não foi possível confirmar a comunicação e a data da ocorrência. Confira os dados no INFODIP.');
                        return;
                    }
                    idOperacao = salvarNovaOperacao(dados);
                    const novaAba = window.open(montarUrlDaOperacao(idOperacao), '_blank');
                    if (!novaAba) throw new Error('Nova aba bloqueada.');
                    try { novaAba.opener = null; } catch (_) { /* Sem impacto funcional. */ }
                    console.log('[INFODIP->ASE] Operação criada.');
                } catch (erro) {
                    if (idOperacao) excluirOperacao(idOperacao);
                    console.warn('[INFODIP->ASE] Não foi possível abrir a operação.', erro);
                    window.alert('Não foi possível abrir o ELO22. Verifique se a abertura de novas abas está permitida.');
                }
            });

            return btn;
        }

        function inserirBotoes() {
            const titulos = listarTitulos(document);
            const validos = new Set(titulos.filter(({ span }) => encontrarContextoDaComunicacao(span)).map(({ span }) => span));
            document.querySelectorAll('[data-ramon-ase-botao]').forEach((botao) => {
                if (!validos.has(botao.previousElementSibling)) botao.remove();
            });
            validos.forEach((span) => {
                if (span.nextElementSibling?.dataset.ramonAseBotao === '1') return;
                span.insertAdjacentElement('afterend', criarBotaoInline(span));
            });
        }

        inserirBotoes();

        let debounceTimer = null;
        const observer = new MutationObserver((mutacoes) => {
            // A inserção do próprio botão não precisa iniciar outra varredura.
            if (mutacoes?.length && mutacoes.every((m) => m.type === 'childList' &&
                !m.removedNodes.length && m.addedNodes.length > 0 &&
                Array.from(m.addedNodes).every((n) => n.dataset?.ramonAseBotao === '1'))) return;
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(inserirBotoes, TEMPOS.DEBOUNCE_INFODIP);
        });

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
            characterData: true
        });

        window.addEventListener('beforeunload', () => {
            clearTimeout(debounceTimer);
            observer.disconnect();
        }, { once: true });
    }

    // =================================================================
    // PARTE 2 — ELO22
    // =================================================================

    if (emElo22) {
        function obterIdOperacaoDaUrl() {
            const hash = location.hash.replace(/^#/, '');
            if (!hash) return null;

            const parametros = new URLSearchParams(hash);
            return parametros.get(PARAMETRO_OPERACAO);
        }

        function removerParametroDaUrl() {
            const parametros = new URLSearchParams(location.hash.replace(/^#/, ''));
            parametros.delete(PARAMETRO_OPERACAO);

            const novoHash = parametros.toString();
            const novaUrl = location.pathname + location.search + (novoHash ? '#' + novoHash : '');
            history.replaceState(null, document.title, novaUrl);
        }

        const idOperacao = obterIdOperacaoDaUrl();
        if (!idOperacaoValido(idOperacao)) return;

        const operacao = lerOperacao(idOperacao);
        if (!validarOperacao(operacao)) {
            excluirOperacao(idOperacao);
            console.warn('[INFODIP->ASE] Operação inexistente ou inválida. Automação cancelada.');
            removerParametroDaUrl();
            const aviso = criarIndicador();
            aviso.atualizar('⚠ Operação inexistente, inválida ou expirada. Abra novamente pelo INFODIP.', 'erro');
            aviso.removerDepois(TEMPOS.AVISO_SUCESSO);
            return;
        }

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
            titulo.textContent = 'INFODIP - Lançar ASE 370';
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
        let falhaRegistrada = false;

        function transicionar(estado, mensagem) {
            if (mensagem) indicador.atualizar(mensagem, estado === ESTADOS.ERRO ? 'erro' : 'normal');
            console.log('[INFODIP->ASE]', estado, mensagem || '');
        }

        function concluirOperacao() {
            indicador.atualizar('✓ Automação concluída. Confira os dados antes de finalizar o lançamento.', 'sucesso');
            console.log('[INFODIP->ASE]', ESTADOS.CONCLUIDO);

            excluirOperacao(idOperacao);
            removerParametroDaUrl();
            indicador.removerDepois(TEMPOS.AVISO_SUCESSO);
        }

        function falhar(mensagem, erro) {
            if (falhaRegistrada) return;
            falhaRegistrada = true;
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
            let ultimaFalha = 0;
            let ultimaConclusao = 0;
            let ociosoDesde = null;
            let disponivel = false;
            let jq = null;

            function sinalizar(falha = false, conclusao = false) {
                sequencia += 1;
                // Qualquer novo evento reinicia apenas a estabilidade real
                // da fila, não o temporizador de cada etapa do fluxo.
                ociosoDesde = null;
                if (falha) ultimaFalha = sequencia;
                if (conclusao) ultimaConclusao = sequencia;

                ouvintes.forEach((fn) => {
                    try {
                        fn();
                    } catch (erro) {
                        console.warn('[INFODIP->ASE] Erro em ouvinte AJAX:', erro);
                    }
                });
            }

            try {
                jq = pagina.jQuery || pagina.$ || null;

                if (jq && typeof jq === 'function') {
                    const doc = jq(pagina.document);

                    for (const evento of ['pfAjaxStart', 'pfAjaxSuccess', 'ajaxStart']) {
                        doc.on(evento + namespace, () => sinalizar());
                    }
                    for (const evento of ['pfAjaxComplete', 'ajaxComplete', 'ajaxStop']) {
                        doc.on(evento + namespace, () => sinalizar(false, true));
                    }
                    for (const evento of ['pfAjaxError', 'ajaxError']) {
                        doc.on(evento + namespace, () => sinalizar(true));
                    }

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
                return filaPrimeFacesVazia() && !(jq && typeof jq.active === 'number' && jq.active > 0);
            }

            function onSignal(fn) {
                ouvintes.add(fn);
                return () => ouvintes.delete(fn);
            }

            function snapshot() {
                const instante = performance.now();
                const ocioso = isIdle();
                if (!ocioso) ociosoDesde = null;
                else if (ociosoDesde === null) ociosoDesde = instante;
                return {
                    sequencia,
                    ultimaFalha,
                    ultimaConclusao,
                    ocioso,
                    ociosoDesde,
                    instante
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
            if (!elemento || !elemento.isConnected) return false;
            if (elemento.disabled) return false;
            if (elemento.getAttribute('aria-disabled') === 'true') return false;
            if (elemento.classList && elemento.classList.contains('ui-state-disabled')) return false;
            if (elemento.closest('[aria-disabled="true"], .ui-state-disabled, fieldset[disabled]')) return false;
            return true;
        }

        function elementoUtilizavel(elemento) {
            return elementoVisivel(elemento) && elementoHabilitado(elemento);
        }

        function encontrarCampo(id) {
            const campo = document.getElementById(id);
            return elementoUtilizavel(campo) && !campo.readOnly ? campo : null;
        }

        function definirValorNativo(campo, valor) {
            const classes = {
                INPUT: window.HTMLInputElement,
                TEXTAREA: window.HTMLTextAreaElement,
                SELECT: window.HTMLSelectElement
            };
            const classe = classes[campo.tagName];
            const descritor = classe && Object.getOwnPropertyDescriptor(classe.prototype, 'value');
            const setter = descritor && descritor.set;

            if (setter) setter.call(campo, valor);
            else campo.value = valor;

            campo.dispatchEvent(new Event('input', { bubbles: true }));
            // Mantém a compatibilidade com os listeners existentes de JSF/PrimeFaces.
            campo.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
            campo.dispatchEvent(new Event('change', { bubbles: true }));
        }

        // Aguarda uma condição usando, nessa ordem:
        // 1) teste imediato;
        // 2) sinais AJAX do PrimeFaces/jQuery;
        // 3) MutationObserver;
        // 4) polling leve como último fallback.
        function aguardarCondicao(testar, opcoes = {}) {
            const timeoutMs = opcoes.timeoutMs ?? TEMPOS.ETAPA;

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

                pollTimer = setInterval(tentar, TEMPOS.POLLING_DOM);
                timeoutTimer = setTimeout(() => finalizar(null), timeoutMs);

                tentar();
            });
        }

        // Uma única espera por estado estável e pela condição observável do DOM.
        // Com resposta AJAX confirmada, usa uma janela curta. Sem eventos,
        // preserva a janela de 450 ms da v2.2.0, sem espera adicional por sinal.
        async function aguardarEstabilidadeAjax(timeoutMs = TEMPOS.ETAPA, marcoAcao = null, confirmar = () => true) {
            const inicial = monitorAjax.snapshot();
            const referencia = marcoAcao || inicial;
            const limite = inicial.instante + timeoutMs;

            while (performance.now() < limite) {
                const atual = monitorAjax.snapshot();
                if (atual.ultimaFalha > referencia.sequencia) return false;

                if (atual.ocioso) {
                    const janela = marcoAcao && atual.ultimaConclusao <= referencia.sequencia
                        ? TEMPOS.ESTABILIDADE_SEM_SINAL : TEMPOS.ESTABILIDADE_AJAX;
                    const desde = marcoAcao
                        ? Math.max(atual.ociosoDesde, marcoAcao.instante) : atual.ociosoDesde;
                    if (atual.instante - desde >= janela && confirmar(atual)) return true;
                }
                await esperar(TEMPOS.POLLING_AJAX);
            }
            return false;
        }

        function encontrarBotaoPorTexto(texto, raiz = document) {
            const spans = raiz.querySelectorAll('span.ui-button-text');
            const encontrados = new Set();

            for (const span of spans) {
                if ((span.textContent || '').trim() !== texto) continue;

                const clicavel = span.closest('button, a, [role="button"]') || span.parentElement;
                if (elementoUtilizavel(clicavel)) {
                    encontrados.add(clicavel);
                }
            }

            return encontrados.size === 1 ? [...encontrados][0] : null;
        }

        function encontrarCampoProcesso() {
            return encontrarCampo(ID_CAMPO_PROCESSO);
        }

        function encontrarBotaoAdicionar() {
            const campo = encontrarCampoProcesso();
            const formulario = campo && campo.closest('form');

            return encontrarBotaoPorTexto('Adicionar', formulario || document);
        }

        function encontrarBotaoContinuar() {
            return encontrarBotaoPorTexto('Continuar');
        }

        function encontrarRotuloASE() {
            const rotulos = Array.from(document.querySelectorAll('label[id$=":ase_label"]')).filter(elementoUtilizavel);
            return rotulos.length === 1 ? rotulos[0] : null;
        }

        function obterParteDoMenu(rotulo, sufixo) {
            if (!rotulo || !rotulo.id || !rotulo.id.endsWith('_label')) return null;
            const idBase = rotulo.id.slice(0, -'_label'.length);
            return document.getElementById(idBase + sufixo);
        }

        function extrairCodigoASE(texto) {
            return String(texto || '').trim().match(/^(\d{3})(?:\s*[-–—]|$)/)?.[1] ?? null;
        }

        function aseEstaSelecionado(codigo, rotulo = encontrarRotuloASE()) {
            if (!rotulo) return false;

            const codigoRotulo = extrairCodigoASE(rotulo.textContent);
            const input = obterParteDoMenu(rotulo, '_input');
            const valor = String(input?.value ?? '').trim();
            const opcao = input?.tagName === 'SELECT' ? input.options?.[input.selectedIndex] : null;
            const codigoOpcao = extrairCodigoASE(opcao?.textContent);

            // O valor interno pode ser um identificador do sistema, e não o
            // código ASE. O texto da opção nativa é a evidência apropriada.
            // Não aceita dois códigos expressamente informados e divergentes.
            if ((codigoRotulo && codigoRotulo !== codigo) || (codigoOpcao && codigoOpcao !== codigo)) return false;
            if (opcao && !codigoOpcao && !valor) return false;
            return codigoRotulo === codigo || codigoOpcao === codigo || valor === codigo;
        }

        function encontrarOpcaoASE(codigo, rotulo) {
            const painel = obterParteDoMenu(rotulo, '_panel');
            const itens = Array.from((painel || document).querySelectorAll('li.ui-selectonemenu-item'))
                .filter((li) => elementoUtilizavel(li) && extrairCodigoASE(li.dataset.label || li.textContent) === codigo);
            return itens.length === 1 ? itens[0] : null;
        }

        function encontrarCampoData() {
            return encontrarCampo(ID_CAMPO_DATA_ELO22);
        }

        function encontrarCampoComplemento() {
            return encontrarCampo(ID_CAMPO_COMPLEMENTO_ELO22);
        }

        function encontrarRotuloMotivo() {
            const rotulo = document.getElementById(ID_CAMPO_MOTIVO_ELO22 + '_label');
            return elementoUtilizavel(rotulo) ? rotulo : null;
        }

        function textoEhMotivoAlvo(texto) {
            const normalizar = (valor) => normalizarTexto(valor).replace(/^(\d+)\s*[-–—]\s*/, '$1 - ');
            return normalizar(texto) === normalizar(MOTIVO_ALVO);
        }

        function encontrarOpcaoMotivo(rotulo) {
            const painel = obterParteDoMenu(rotulo, '_panel');
            const raiz = painel || document;
            const itens = Array.from(raiz.querySelectorAll(`[id="${ID_OPCAO_MOTIVO_ELO22}"]`))
                .filter((item) => item.tagName === 'LI' && elementoUtilizavel(item) &&
                    textoEhMotivoAlvo(item.textContent) &&
                    (!item.dataset.label || textoEhMotivoAlvo(item.dataset.label)));
            return itens.length === 1 ? itens[0] : null;
        }

        function motivoEstaSelecionado(rotulo = encontrarRotuloMotivo()) {
            if (!rotulo || !textoEhMotivoAlvo(rotulo.textContent)) return false;
            const input = obterParteDoMenu(rotulo, '_input');
            const opcao = input?.tagName === 'SELECT' ? input.options?.[input.selectedIndex] : null;
            // Quando o componente disponibiliza uma seleção nativa, ela precisa
            // existir e concordar com o rótulo, não apenas com o código exibido.
            return input?.tagName !== 'SELECT' || Boolean(opcao && textoEhMotivoAlvo(opcao.textContent));
        }

        // A identidade só é considerada confirmada a partir de título exibido
        // fora do campo editável do passo inicial, associado a um rótulo.
        function normalizarTituloExibido(texto) {
            const valor = String(texto || '').trim();
            if (!/^[\d\s.-]+$/.test(valor)) return null;
            const numero = valor.replace(/[\s.-]/g, '');
            return tituloValido(numero) ? numero : null;
        }

        function ehRotuloTitulo(texto) {
            return ['titulo', 'titulo eleitoral', 'inscricao eleitoral'].includes(normalizarTexto(texto).replace(/\s*:\s*$/, ''));
        }

        // No passo 1 do ELO22, a grade de eleitores adicionados identifica
        // o título pela coluna "Inscrição", não por "Título Eleitoral".
        // Aceita esse rótulo somente na grade identificada pelo próprio ELO.
        function lerTabelaEleitoresAdicionados() {
            const grades = [];
            for (const tabela of document.querySelectorAll('table')) {
                if (!elementoVisivel(tabela)) continue;
                const linhas = Array.from(tabela.rows || []);
                const noComponente = tabela.id === ID_TABELA_ELEITORES ||
                    Boolean(tabela.closest(`[id="${ID_TABELA_ELEITORES}"]`));

                for (const linha of linhas) {
                    const celulas = Array.from(linha.cells || []);
                    const indice = celulas.findIndex((celula) => celula.tagName === 'TH' &&
                        elementoVisivel(celula) &&
                        (noComponente || celula.id.startsWith(ID_TABELA_ELEITORES + ':')) &&
                        normalizarTexto(celula.innerText ?? celula.textContent) === 'inscricao');
                    if (indice < 0) continue;

                    const inscricoes = [];
                    for (const registro of linhas) {
                        const celula = registro.cells[indice];
                        if (registro === linha || !elementoVisivel(registro) || celula?.tagName !== 'TD') continue;
                        // Linhas de detalhes ou mensagens de lista vazia não têm
                        // a coluna Inscrição na posição do cabeçalho.
                        if (!elementoVisivel(celula)) continue;
                        inscricoes.push(normalizarTituloExibido(celula.innerText ?? celula.textContent));
                    }
                    grades.push(inscricoes);
                }
            }

            if (grades.length === 0) return null;
            if (grades.length !== 1) return { ambigua: true, inscricoes: [] };
            return { ambigua: false, inscricoes: grades[0] };
        }

        function eleitorUnicoNaTabela(tabela) {
            return Boolean(tabela && !tabela.ambigua && tabela.inscricoes.length === 1 &&
                tabela.inscricoes[0] === operacao.titulo);
        }

        function obterTitulosExibidos() {
            const encontrados = new Set();
            const adicionar = (texto) => {
                const titulo = normalizarTituloExibido(texto);
                if (titulo) encontrados.add(titulo);
            };
            const textoExibido = (elemento) => elementoVisivel(elemento) &&
                !elemento.querySelector('input, textarea, select') ? (elemento.innerText ?? elemento.textContent) : '';

            for (const elemento of document.querySelectorAll('span, label, td, dd, p')) {
                const texto = String(textoExibido(elemento) || '').trim();
                const match = texto.match(/^(?:T[ií]tulo(?:\s+Eleitoral)?|Inscri[çc][ãa]o\s+Eleitoral)\s*:?\s*([\d\s.-]+)$/i);
                if (match) adicionar(match[1]);
            }

            for (const rotulo of document.querySelectorAll('dt, label')) {
                if (!elementoVisivel(rotulo) || !ehRotuloTitulo(rotulo.innerText ?? rotulo.textContent)) continue;
                const associado = rotulo.tagName === 'LABEL' && rotulo.getAttribute('for')
                    ? document.getElementById(rotulo.getAttribute('for')) : rotulo.nextElementSibling;
                if (!associado || !elementoVisivel(associado) || associado.id === ID_CAMPO_PROCESSO) continue;
                if (associado.tagName === 'INPUT') {
                    if (associado.readOnly) adicionar(associado.value);
                } else if (['DD', 'SPAN', 'P', 'DIV'].includes(associado.tagName)) {
                    adicionar(textoExibido(associado));
                }
            }

            for (const linha of document.querySelectorAll('tr')) {
                if (!elementoVisivel(linha)) continue;
                const celulas = Array.from(linha.cells || []);
                for (let i = 0; i + 1 < celulas.length; i += 1) {
                    if (ehRotuloTitulo(textoExibido(celulas[i]))) adicionar(textoExibido(celulas[i + 1]));
                }
            }

            for (const tabela of document.querySelectorAll('table')) {
                if (!elementoVisivel(tabela)) continue;
                const linhas = Array.from(tabela.rows || []);
                // Coluna identificada explicitamente pelo cabeçalho da tabela.
                const cabecalho = linhas.find((linha) => Array.from(linha.cells || []).some((celula) => celula.tagName === 'TH' && ehRotuloTitulo(textoExibido(celula))));
                if (!cabecalho) continue;
                const indice = Array.from(cabecalho.cells).findIndex((celula) => ehRotuloTitulo(textoExibido(celula)));
                if (indice < 0) continue;
                for (const linha of linhas) {
                    if (linha !== cabecalho && linha.cells[indice]?.tagName === 'TD' && elementoVisivel(linha)) {
                        adicionar(textoExibido(linha.cells[indice]));
                    }
                }
            }

            return encontrados;
        }

        function verificarIdentidadeDaTela() {
            const titulos = obterTitulosExibidos();
            const tabela = lerTabelaEleitoresAdicionados();
            if (tabela?.ambigua || (tabela?.inscricoes.length && !eleitorUnicoNaTabela(tabela))) return 'INCOMPATIVEL';
            if (eleitorUnicoNaTabela(tabela)) titulos.add(operacao.titulo);
            if (titulos.size === 0) return 'DESCONHECIDA';
            return titulos.size === 1 && titulos.has(operacao.titulo) ? 'CONFIRMADA' : 'INCOMPATIVEL';
        }

        let identidadeConfirmadaNestaExecucao = false;

        function exigirIdentidadeDaTela(permitirAusente = false) {
            const identidade = verificarIdentidadeDaTela();
            if (identidade === 'CONFIRMADA') {
                identidadeConfirmadaNestaExecucao = true;
                return true;
            }
            if (identidade === 'DESCONHECIDA' && permitirAusente && identidadeConfirmadaNestaExecucao) return true;
            falhar(identidade === 'INCOMPATIVEL'
                ? 'O título exibido não corresponde unicamente à comunicação. Confira o eleitor.'
                : 'Não foi possível confirmar o título eleitoral exibido pelo ELO22. Confira e prossiga manualmente.');
            return false;
        }

        // Reutiliza a espera, a validação do limite e a confirmação após AJAX
        // nos três campos; reaplica somente quando a página reconstrói o valor.
        async function preencherCampoConfirmado(localizar, valor, normalizar = (v) => String(v ?? '')) {
            const limite = performance.now() + TEMPOS.ETAPA;
            const cabe = (campo) => !(campo.maxLength >= 0 && valor.length > campo.maxLength);

            const campoInicial = await aguardarCondicao(localizar, { timeoutMs: TEMPOS.ETAPA });
            if (!campoInicial || !cabe(campoInicial)) return false;

            while (performance.now() < limite) {
                const campo = localizar();
                if (!campo) {
                    await esperar(TEMPOS.REAPLICAR_CAMPO);
                    continue;
                }
                if (!cabe(campo)) return false;
                if (localizar !== encontrarCampoProcesso && !exigirIdentidadeDaTela(true)) return false;
                const marco = monitorAjax.snapshot();
                const mudou = normalizar(campo.value) !== valor;
                if (mudou) definirValorNativo(campo, valor);

                const restante = limite - performance.now();
                if (restante <= 0) return false;
                const estavel = await aguardarEstabilidadeAjax(
                    Math.min(TEMPOS.ESTABILIDADE_APOS_ACAO, restante), mudou ? marco : null
                );
                if (!estavel || performance.now() >= limite) return false;

                const final = localizar();
                if (final && cabe(final) && normalizar(final.value) === valor) return true;
                await esperar(TEMPOS.REAPLICAR_CAMPO);
            }
            return false;
        }

        // -------------------------------------------------------------
        // ETAPAS DA MÁQUINA DE ESTADOS
        // -------------------------------------------------------------

        async function garantirTituloPreenchido() {
            transicionar(ESTADOS.AGUARDANDO_PROCESSO, 'Aguardando campo do título eleitoral...');
            if (!await preencherCampoConfirmado(encontrarCampoProcesso, operacao.titulo, (v) => String(v ?? '').trim())) return false;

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

            if (!await aguardarEstabilidadeAjax(TEMPOS.ETAPA, null, () => Boolean(encontrarBotaoAdicionar()))) return null;

            // Confirma novamente o valor imediatamente antes do clique.
            const campoAtual = encontrarCampoProcesso();
            if (!campoAtual || String(campoAtual.value || '').trim() !== operacao.titulo) {
                console.warn('[INFODIP->ASE] Clique em Adicionar bloqueado: o título deixou de estar confirmado.');
                return null;
            }

            if (verificarIdentidadeDaTela() !== 'DESCONHECIDA') {
                console.warn('[INFODIP->ASE] Já existe título exibido na página. Adicionar bloqueado para conferência.');
                return null;
            }

            const botaoAtual = encontrarBotaoAdicionar();
            if (!botaoAtual) return null;

            const marcoAjax = monitorAjax.snapshot();
            botaoAtual.click();
            adicionarAcionadoNestaExecucao = true;
            console.log('[INFODIP->ASE] Clique em Adicionar. Marco AJAX:', marcoAjax.sequencia);

            return marcoAjax;
        }

        async function aguardarContinuar(marcoAjaxAdicionar) {
            transicionar(ESTADOS.AGUARDANDO_CONTINUAR, 'Aguardando resposta do ELO após Adicionar...');

            // O botão pode estar presente antes de adicionar. Mesmo que a
            // resposta AJAX tenha concluído, aguarda a atualização da lista.
            const ok = await aguardarEstabilidadeAjax(TEMPOS.ESTABILIDADE_APOS_ACAO, marcoAjaxAdicionar,
                () => Boolean(encontrarBotaoContinuar()) && verificarIdentidadeDaTela() !== 'DESCONHECIDA');
            return ok ? encontrarBotaoContinuar() : null;
        }

        async function clicarContinuar(botaoRecebido) {
            // O campo Inscrição continua presente depois de Adicionar. Em uma
            // retomada, somente a grade do passo 1 pode comprovar que já existe
            // exatamente um eleitor adicionado e que ele corresponde à operação.
            if (encontrarCampoProcesso() && !adicionarAcionadoNestaExecucao &&
                !eleitorUnicoNaTabela(lerTabelaEleitoresAdicionados())) {
                console.warn('[INFODIP->ASE] Continuar bloqueado: passo inicial ainda está ativo.');
                return null;
            }

            const botao = encontrarBotaoContinuar() || botaoRecebido;
            if (!elementoUtilizavel(botao)) return null;

            const marcoAjax = monitorAjax.snapshot();
            botao.click();
            indicador.atualizar('Aguardando etapa do ASE...');
            return marcoAjax;
        }

        async function aguardarComboASE(marcoAjaxContinuar = null) {
            transicionar(ESTADOS.AGUARDANDO_ASE, 'Aguardando campo do ASE...');

            const ok = await aguardarEstabilidadeAjax(TEMPOS.ETAPA, marcoAjaxContinuar,
                () => Boolean(encontrarRotuloASE()));
            return ok ? encontrarRotuloASE() : null;
        }

        async function selecionarOpcaoMenu({ rotuloRecebido, localizarRotulo, localizarOpcao, estaSelecionado,
            estadoSelecionando, estadoSelecionado, mensagemSelecionando, mensagemJaSelecionado, mensagemSelecionado }) {
            const rotulo = localizarRotulo() || rotuloRecebido;
            if (!elementoUtilizavel(rotulo)) return false;

            if (estaSelecionado(rotulo)) {
                transicionar(estadoSelecionado, mensagemJaSelecionado);
                return true;
            }

            transicionar(estadoSelecionando, mensagemSelecionando);

            rotulo.click();

            const opcao = await aguardarCondicao(
                () => localizarOpcao(localizarRotulo() || rotulo),
                { timeoutMs: TEMPOS.OPCAO_MENU }
            );

            if (!elementoUtilizavel(opcao)) return false;
            if (!exigirIdentidadeDaTela(true)) return false;

            const marco = monitorAjax.snapshot();
            opcao.click();

            // A seleção e a estabilidade da fila são aguardadas em uma só etapa.
            if (!await aguardarEstabilidadeAjax(TEMPOS.ETAPA, marco,
                () => estaSelecionado(localizarRotulo()))) return false;

            transicionar(estadoSelecionado, mensagemSelecionado);
            return true;
        }

        function selecionarASE(codigo, rotuloRecebido) {
            return selecionarOpcaoMenu({
                rotuloRecebido,
                localizarRotulo: encontrarRotuloASE,
                localizarOpcao: (rotulo) => encontrarOpcaoASE(codigo, rotulo),
                estaSelecionado: (rotulo) => aseEstaSelecionado(codigo, rotulo),
                estadoSelecionando: ESTADOS.SELECIONANDO_ASE,
                estadoSelecionado: ESTADOS.ASE_SELECIONADO,
                mensagemSelecionando: `Selecionando ASE ${codigo}...`,
                mensagemJaSelecionado: `✓ ASE ${codigo} já está selecionado.`,
                mensagemSelecionado: `✓ ASE ${codigo} selecionado.`
            });
        }

        async function selecionarMotivo() {
            transicionar(ESTADOS.AGUARDANDO_MOTIVO, 'Aguardando campo Motivo/Forma...');
            const rotulo = await aguardarCondicao(encontrarRotuloMotivo);
            if (!rotulo || !exigirIdentidadeDaTela(true)) return false;
            return selecionarOpcaoMenu({
                rotuloRecebido: rotulo,
                localizarRotulo: encontrarRotuloMotivo,
                localizarOpcao: encontrarOpcaoMotivo,
                estaSelecionado: motivoEstaSelecionado,
                estadoSelecionando: ESTADOS.SELECIONANDO_MOTIVO,
                estadoSelecionado: ESTADOS.MOTIVO_SELECIONADO,
                mensagemSelecionando: 'Selecionando Motivo/Forma...',
                mensagemJaSelecionado: '✓ Motivo/Forma já está selecionado.',
                mensagemSelecionado: '✓ Motivo/Forma selecionado.'
            });
        }

        async function preencherDataOcorrencia(valor) {
            if (!dataValida(valor)) return false;
            transicionar(ESTADOS.AGUARDANDO_DATA, 'Aguardando Data da Ocorrência...');
            if (!await preencherCampoConfirmado(encontrarCampoData, valor, (v) => String(v ?? '').trim())) return false;
            transicionar(ESTADOS.DATA_PREENCHIDA, '✓ Data da Ocorrência preenchida.');
            return true;
        }

        async function preencherComplemento(valor) {
            // Não limpa nem altera o campo do ELO22 quando não há texto na origem.
            if (!valor || !valor.trim()) return true;

            transicionar(ESTADOS.AGUARDANDO_COMPLEMENTO, 'Aguardando campo de complemento...');
            if (!await preencherCampoConfirmado(encontrarCampoComplemento, valor)) return false;
            transicionar(ESTADOS.COMPLEMENTO_PREENCHIDO, '✓ Complemento preenchido e confirmado.');
            return true;
        }

        // Determina a etapa visível mais avançada. Isso permite recuperar uma
        // operação se houver refresh ou se a tela já tiver avançado antes de o
        // userscript terminar de inicializar.
        function detectarEtapaAtual() {
            // O ASE continua tendo prioridade por ser uma etapa posterior.
            if (encontrarRotuloASE()) return 'ASE';

            // Uma lista já preenchida tem prioridade sobre o campo Inscrição,
            // que permanece editável. A identidade é conferida antes de avançar,
            // inclusive quando a lista contém outro eleitor ou várias linhas.
            const tabela = lerTabelaEleitoresAdicionados();
            if (tabela?.ambigua || tabela?.inscricoes.length) return 'CONTINUAR';

            // Sem eleitores comprovadamente listados, a presença do campo
            // Inscrição caracteriza o passo inicial, ainda que Continuar esteja visível.
            const processo = encontrarCampoProcesso();
            if (processo) return 'PROCESSO';

            const continuar = encontrarBotaoContinuar();
            if (continuar) return 'CONTINUAR';

            return 'DESCONHECIDA';
        }

        async function executarFluxo() {
            try {
                transicionar(ESTADOS.INICIANDO, 'Identificando a etapa atual do ELO22...');

                // Dá ao DOM a oportunidade de terminar o primeiro desenho.
                if (!await aguardarEstabilidadeAjax(TEMPOS.INICIALIZACAO)) {
                    falhar('A página não ficou estável. Recarregue ou confira o ELO22 manualmente.');
                    return;
                }

                let etapa = detectarEtapaAtual();

                if (etapa === 'DESCONHECIDA') {
                    etapa = await aguardarCondicao(() => {
                        const atual = detectarEtapaAtual();
                        return atual !== 'DESCONHECIDA' ? atual : null;
                    });
                    if (!etapa) {
                        falhar('Não foi possível identificar a etapa do ELO22. Confira a página.');
                        return;
                    }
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
                        falhar('O ELO22 não confirmou a resposta esperada após Adicionar. Confira a tela.');
                        return;
                    }

                    if (!exigirIdentidadeDaTela()) return;
                    indicador.atualizar('✓ Eleitor adicionado e título confirmado.');

                    marcoAjaxContinuar = await clicarContinuar(botaoContinuar);
                    if (marcoAjaxContinuar === null) {
                        falhar('Não foi possível acionar o botão "Continuar".');
                        return;
                    }
                } else if (etapa === 'CONTINUAR') {
                    // Retoma a lista já preenchida (ou uma etapa sem o campo de
                    // processo) somente se o título continuar confirmado.
                    if (!exigirIdentidadeDaTela()) return;
                    indicador.atualizar('Retomando automação na etapa Continuar...');
                    marcoAjaxContinuar = await clicarContinuar(encontrarBotaoContinuar());
                    if (marcoAjaxContinuar === null) {
                        falhar('Não foi possível retomar pelo botão "Continuar".');
                        return;
                    }
                } else if (!exigirIdentidadeDaTela()) return;

                // Etapa 2: combo ASE.
                const rotuloASE = await aguardarComboASE(marcoAjaxContinuar);
                if (!rotuloASE) {
                    falhar('O campo de ASE não apareceu após avançar a tela.');
                    return;
                }

                if (!exigirIdentidadeDaTela(true)) return;

                const aseOk = await selecionarASE(CODIGO_ASE, rotuloASE);
                if (!aseOk) {
                    falhar(`Não foi possível selecionar ou confirmar o ASE ${CODIGO_ASE}.`);
                    return;
                }

                if (!exigirIdentidadeDaTela(true)) return;

                // Etapa 3: Data da Ocorrência.
                const dataOk = await preencherDataOcorrencia(operacao.data);
                if (!dataOk) {
                    falhar('Não foi possível preencher e confirmar a Data da Ocorrência.');
                    return;
                }

                if (!exigirIdentidadeDaTela(true)) return;

                // Etapa 4: complemento, somente depois da Data da Ocorrência.
                const complementoOk = await preencherComplemento(operacao.complemento);
                if (!complementoOk) {
                    falhar('Não foi possível preencher e confirmar o complemento. Confira o campo e seu limite de caracteres.');
                    return;
                }

                // Etapa 5: Motivo/Forma, somente após a data e o complemento.
                if (!exigirIdentidadeDaTela(true)) return;
                if (!aseEstaSelecionado(CODIGO_ASE)) {
                    falhar('O ASE deixou de estar confirmado. Confira a seleção antes de prosseguir.');
                    return;
                }
                const motivoOk = await selecionarMotivo();
                if (!motivoOk) {
                    falhar('Não foi possível selecionar ou confirmar o Motivo/Forma: ' + MOTIVO_ALVO + '.');
                    return;
                }

                // Revalida os dados após a última atualização AJAX, sem acionar
                // a confirmação final, que continua sob responsabilidade do usuário.
                if (!exigirIdentidadeDaTela(true)) return;
                if (!aseEstaSelecionado(CODIGO_ASE) ||
                    !motivoEstaSelecionado() ||
                    String(encontrarCampoData()?.value ?? '').trim() !== operacao.data ||
                    (operacao.complemento?.trim() && encontrarCampoComplemento()?.value !== operacao.complemento)) {
                    falhar('Algum dado foi alterado durante o processamento. Confira a tela antes de finalizar.');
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

        async function iniciarOperacao() {
            try {
                // Exclusão mútua entre abas que carreguem o mesmo identificador.
                // Abas com operações diferentes continuam independentes.
                if (typeof navigator !== 'undefined' && navigator.locks?.request) {
                    await navigator.locks.request('ramon-ase-' + idOperacao, { ifAvailable: true }, async (lock) => {
                        if (!lock) {
                            falhar('Esta operação está sendo executada em outra aba.');
                            return;
                        }
                        if (!validarOperacao(lerOperacao(idOperacao))) {
                            falhar('A operação já foi encerrada ou expirou.');
                            return;
                        }
                        await executarFluxo();
                    });
                } else {
                    await executarFluxo();
                }
            } catch (erro) {
                falhar('Não foi possível iniciar a operação. Confira a página.', erro);
            } finally {
                monitorAjax.destruir();
            }
        }

        iniciarOperacao();
    }
})();
