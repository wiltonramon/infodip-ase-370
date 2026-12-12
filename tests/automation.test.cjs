const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const fonte = fs.readFileSync(path.join(__dirname, '..', 'infodip-ase-370.user.js'), 'utf8');
const TITULO = '000000000001';
const OUTRO = '000000000002';
const DATA = '29/02/2024';
const MOTIVO = '1 - EXTINÇÃO DA CAUSA DE RESTRIÇÃO';
const OP = 'teste-operacao-0001';
const CHAVE = `ramon_ase_operacao_${OP}`;

// Ambiente DOM mínimo, determinístico e inteiramente fictício. Nenhuma conexão
// com os sistemas reais é realizada pelos testes.
function ambiente(host, options = {}) {
    let tempo = 0;
    let tempoConclusao = null;
    let proximo = 1;
    const timers = new Map();
    const observadores = new Set();
    const eventosAjax = new Map();
    const logs = [], alertas = [], abas = [], cliques = [];
    const valores = new Map(options.valores || []);
    const agora = 1800000000000;

    function agendar(fn, delay, intervalo = false) {
        const id = proximo++;
        timers.set(id, { fn, instante: tempo + Math.max(1, delay || 0), delay: Math.max(1, delay || 0), intervalo });
        return id;
    }
    const limpar = (id) => timers.delete(id);
    const notificar = () => { for (const o of observadores) o.cb(); };

    class Elemento {
        constructor(tag, texto = '', attrs = {}) {
            this.tagName = tag.toUpperCase();
            this._texto = texto;
            this.children = [];
            this.parentElement = null;
            this.attrs = attrs;
            this.id = attrs.id || '';
            this.className = attrs.class || '';
            this.dataset = {};
            this.style = {};
            this.disabled = false;
            this.readOnly = false;
            this.listeners = {};
        }
        get textContent() { return this._texto + this.children.map(x => x.textContent).join(''); }
        set textContent(valor) { this._texto = valor; this.children = []; }
        get innerText() { return this.textContent; }
        get isConnected() { return this === html || Boolean(this.parentElement?.isConnected); }
        get nextElementSibling() { const p = this.parentElement; return p?.children[p.children.indexOf(this) + 1] || null; }
        get previousElementSibling() { const p = this.parentElement; return p?.children[p.children.indexOf(this) - 1] || null; }
        get classList() { return { contains: c => this.className.split(/\s+/).includes(c) }; }
        get cells() { return this.children.filter(x => ['TD', 'TH'].includes(x.tagName)); }
        get rows() { return this.querySelectorAll('tr'); }
        getClientRects() { return this.isConnected && this.style.display !== 'none' && !this.ancestors().some(x => x.style.display === 'none') ? [{}] : []; }
        ancestors() { const r = []; for(let x = this.parentElement; x; x = x.parentElement) r.push(x); return r; }
        setAttribute(k,v) { this.attrs[k] = v; }
        getAttribute(k) { return this.attrs[k] ?? null; }
        addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
        dispatchEvent(ev) { for (const fn of this.listeners[ev.type] || []) fn(ev); }
        click() { this.dispatchEvent({ type:'click', preventDefault(){}, stopPropagation(){} }); }
        append(...children) { for(const x of children) { x.remove(); x.parentElement = this; this.children.push(x); } }
        appendChild(x) { this.append(x); return x; }
        remove() { if(this.parentElement) { const p = this.parentElement; p.children = p.children.filter(x => x !== this); this.parentElement = null; } }
        insertAdjacentElement(_, x) { const p = this.parentElement; x.parentElement=p; p.children.splice(p.children.indexOf(this)+1, 0, x); }
        matches(sel) {
            if(sel === '[data-ramon-ase-botao]') return this.dataset.ramonAseBotao !== undefined;
            const m = sel.match(/^([\w-]+)?(?:\.([\w-]+))?(?:\[([\w-]+)(\$?=)?(?:"([^"]*)")?\])?$/);
            if (!m) return false;
            const [, tag, cls, attr, op, val] = m;
            if(tag && tag.toUpperCase() !== this.tagName) return false;
            if(cls && !this.classList.contains(cls)) return false;
            if(attr) {
                const actual = attr === 'id' ? this.id : this.getAttribute(attr);
                if(op === '=' && actual !== val) return false;
                if(op === '$=' && !String(actual ?? '').endsWith(val)) return false;
                if(!op && actual == null) return false;
            }
            return true;
        }
        querySelectorAll(selector) {
            const sels = selector.split(',').map(s => s.trim());
            const r = [];
            function walk(x) { for(const c of x.children) { if(sels.some(s=>c.matches(s))) r.push(c); walk(c); } }
            walk(this); return r;
        }
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
        closest(selector) { const sels = selector.split(',').map(s=>s.trim()); return [this, ...this.ancestors()].find(e=>sels.some(s=>e.matches(s))) || null; }
    }
    class Input extends Elemento {
        constructor(id, maxLength=-1) { super('input','',{id}); this._valor=''; this.maxLength=maxLength; }
        get value() { return this._valor; }
        set value(v) { if (!(this instanceof Input)) throw new TypeError('setter indevido'); this._valor=String(v); }
    }
    class Textarea extends Elemento {
        constructor(id, maxLength=70) { super('textarea','',{id}); this._valor=''; this.maxLength=maxLength; }
        get value() { return this._valor; }
        set value(v) { if (!(this instanceof Textarea)) throw new TypeError('setter indevido'); this._valor=String(v); }
    }
    class Select extends Elemento {
        constructor(id) { super('select','',{id}); this.options=[]; this.selectedIndex=0; this._valor=''; }
        get value(){return this._valor;}
        set value(v){this._valor=String(v);}
    }
    class Evento { constructor(type) { this.type=type; } }
    const html = new Elemento('html'), body = new Elemento('body');
    html.append(body);
    const document = {
        documentElement: html, body, title: 'Teste',
        querySelectorAll: s => html.querySelectorAll(s),
        querySelector: s => html.querySelector(s),
        getElementById: id => html.querySelector(`[id="${id}"]`),
        createElement: tag => new Elemento(tag)
    };
    const jq = () => ({
        on(name, fn) { eventosAjax.set(name, fn); },
        off(ns) { for(const k of eventosAjax.keys()) if(k.endsWith(ns)) eventosAjax.delete(k); }
    });
    jq.active = 0;
    const fire = (tipo) => { for(const [k, fn] of eventosAjax) if(k.startsWith(tipo+'.')) fn(); };
    function ajax(fn, erro = false, atraso = 300) {
        jq.active++;
        fire('pfAjaxStart');
        agendar(() => {
            jq.active--;
            if (erro) fire('pfAjaxError');
            else { fn(); fire('pfAjaxSuccess'); }
            fire('pfAjaxComplete'); notificar();
        }, atraso);
    }
    const location = { hostname: host, hash: host.startsWith('cad-elo') ? `#ramonAseOp=${OP}` : '', pathname: '/teste', search:'' };
    const window = {
        crypto: { randomUUID: () => `uuid-ficticio-${proximo++}` },
        HTMLInputElement:Input, HTMLTextAreaElement:Textarea, HTMLSelectElement:Select,
        document, jQuery:jq,
        PrimeFaces:{ajax:{Queue:{isEmpty:()=>jq.active===0,xhrs:[]}}},
        addEventListener(){},
        getComputedStyle: e=>({ display:e.style.display||'block', visibility:e.style.visibility||'visible' }),
        alert: m=>alertas.push(m),
        open: (url)=>{ abas.push(url); return {}; }
    };
    if(options.semJQuery) { delete window.jQuery; delete window.PrimeFaces; }
    const sandbox = {
        window, unsafeWindow:window, document, location,
        navigator: options.bloqueio ? { locks:{ request:async(_,__,fn)=>fn(null) }} : {},
        history:{ replaceState(_,__,url){location.hash = url.includes('#') ? url.slice(url.indexOf('#')) : ''; }},
        URL, URLSearchParams, Event:Evento, KeyboardEvent:Evento,
        MutationObserver: class { constructor(cb){this.cb=cb;} observe(){observadores.add(this);} disconnect(){observadores.delete(this);} },
        console:{ log:(...a)=>{logs.push(a); if(a[1]==='CONCLUIDO') tempoConclusao=tempo;}, warn:(...a)=>logs.push(a), error:(...a)=>logs.push(a) },
        Date: class extends Date { static now(){return agora+tempo;} },
        performance:{now:()=>tempo},
        setTimeout:agendar, clearTimeout:limpar, setInterval:(fn,ms)=>agendar(fn,ms,true), clearInterval:limpar,
        GM_getValue:(k,d)=>valores.get(k)??d, GM_setValue:(k,v)=>valores.set(k,v), GM_deleteValue:k=>valores.delete(k), GM_listValues:()=>[...valores.keys()]
    };
    const el = (tag, text='', attrs={}) => new Elemento(tag,text,attrs);
    function botao(nome, fn) { const b=el('button'); b.append(el('span',nome,{class:'ui-button-text'})); b.addEventListener('click',()=>{cliques.push(nome); fn?.();}); return b; }
    function tituloExibido(titulo) { const tabela=el('table'), cab=el('tr'), linha=el('tr'); cab.append(el('th','Título Eleitoral')); linha.append(el('td',titulo)); tabela.append(cab,linha); return tabela; }
    async function drenar() {
        for(let i=0;i<5000;i++) {
            await new Promise(resolve=>setImmediate(resolve));
            if(!timers.size) return;
            const [id,t] = [...timers.entries()].sort((a,b)=>a[1].instante-b[1].instante||a[0]-b[0])[0];
            tempo=t.instante;
            if(t.intervalo) t.instante+=t.delay; else timers.delete(id);
            t.fn();
        }
        throw new Error('Tempo virtual excedido; possível espera sem encerramento.');
    }
    return { el, Input, Textarea, Select, body, document, banco:valores, agora, logs, alertas, abas, cliques, ajax, agendar, notificar, drenar, botao, tituloExibido, eventosAjax, get tempoConclusao(){return tempoConclusao;}, rodar:()=>vm.runInNewContext(fonte,sandbox) };
}

function criarComunicacao(a, titulo, data, complemento) {
    const bloco=a.el('div');
    const span=a.el('span',`Título Eleitoral: ${titulo}`,{class:'fontBlack'});
    const tipo=a.el('span','Extinção de Punibilidade',{class:'fontBlackBold'});
    const linha=a.el('tr','',{id:'row_form_processar_comunicacao_dataOcorrencia'});
    linha.append(a.el('td','Data da Ocorrência'),a.el('td',data));
    const campo=new a.Textarea('complemento'); campo.value=complemento;
    bloco.append(span,tipo,linha,campo); a.body.append(bloco);
    return {bloco,span,campo};
}

function prepararElo(opcoes = {}) {
    const a = ambiente('cad-elo.tse.jus.br', { bloqueio:opcoes.bloqueio, semJQuery:opcoes.semJQuery });
    a.banco.set(CHAVE, JSON.stringify({titulo:TITULO,data:DATA,complemento:opcoes.semComplemento?null:' INFODIP TESTE ',criadaEm:a.agora}));
    let data, complemento, rotulo, rotuloMotivo, repeticoes=0;
    const observacoesMotivo = [];
    // Reprodução da estrutura observada no passo 1: coluna Inscrição após Seq.
    // Os valores e nomes utilizados são exclusivamente fictícios.
    function gradeInscricao(inscricoes, identificada = true) {
        const tabela=a.el('table'), cab=a.el('tr');
        const id=identificada ? 'formPasso1:tabelaEleitores:j_idt43' : 'outraGrade:coluna';
        cab.append(a.el('th',''),a.el('th','Seq.'),a.el('th','Inscrição',{id}),a.el('th','Eleitor(a)'),a.el('th','Dt. Nascimento'),a.el('th','Situação'),a.el('th','Ação'));
        tabela.append(cab);
        for (const [i, inscricao] of inscricoes.entries()) {
            const linha=a.el('tr');
            linha.append(a.el('td',''),a.el('td',String(i+1)),a.el('td',inscricao),a.el('td','PESSOA FICTÍCIA'),a.el('td','01/01/2000'),a.el('td','TESTE'),a.el('td','Remover'));
            tabela.append(linha);
        }
        if (!inscricoes.length) { const vazia=a.el('tr'); vazia.append(a.el('td','Nenhum eleitor')); tabela.append(vazia); }
        return tabela;
    }
    function criarData() {
        const campo=new a.Input('form:rolagem:dataOcorrencia_input');
        campo.addEventListener('change',()=>{
            if(opcoes.recriarData && repeticoes++===0) a.ajax(()=>{ const pai=campo.parentElement; campo.remove(); data=criarData(); pai.append(data); },false,opcoes.atrasoRecriarData??300);
        });
        return campo;
    }
    function telaAse(titulo = TITULO) {
        for(const c of [...a.body.children]) if(c.id!=='ramon-ase-status') c.remove();
        if(!opcoes.ocultarAse) a.body.append(a.tituloExibido(titulo));
        const form=a.el('form');
        rotulo=a.el('label','Selecione',{id:'form:rolagem:ase_label'});
        const painel=a.el('div','',{id:'form:rolagem:ase_panel'}); painel.style.display='none';
        const input=new a.Select('form:rolagem:ase_input');
        const opcao=a.el('li','370 - Teste',{class:'ui-selectonemenu-item'});
        rotulo.addEventListener('click',()=>{a.cliques.push('Abrir ASE'); painel.style.display='block';});
        opcao.addEventListener('click',()=>{a.cliques.push('ASE 370'); a.ajax(()=>{
            rotulo.textContent=opcoes.rotuloAse??'370 - Teste';
            input.value=opcoes.valorInternoAse??'370';
            input.options=[{textContent:opcoes.nomeOpcaoAse??'370 - Teste'}]; input.selectedIndex=0;
            painel.style.display='none';
        });});
        painel.append(opcao); data=criarData(); complemento=new a.Textarea('form:rolagem:complementoLivre',opcoes.limite??70);
        if(opcoes.semComplemento) complemento.value='Valor existente';
        form.append(rotulo,painel,input,data,complemento);
        if(!opcoes.semMotivo) {
            rotuloMotivo=a.el('label',opcoes.motivoJaSelecionado?MOTIVO:'Selecione',{id:'form:rolagem:motivo_label'});
            const painelMotivo=a.el('div','',{id:'form:rolagem:motivo_panel'}); painelMotivo.style.display='none';
            const inputMotivo=new a.Select('form:rolagem:motivo_input');
            inputMotivo.value=opcoes.motivoJaSelecionado?'1':'';
            inputMotivo.options=[{textContent:opcoes.motivoJaSelecionado?MOTIVO:'Selecione'}]; inputMotivo.selectedIndex=0;
            const textoOpcao=opcoes.textoMotivo??MOTIVO;
            const opcaoMotivo=a.el('li',textoOpcao,{id:opcoes.idMotivoErrado?'form:rolagem:motivo_2':'form:rolagem:motivo_1',class:'ui-selectonemenu-item ui-selectonemenu-list-item ui-corner-all',role:'option'});
            opcaoMotivo.dataset.label=textoOpcao;
            rotuloMotivo.addEventListener('click',()=>{a.cliques.push('Abrir Motivo'); painelMotivo.style.display='block';});
            opcaoMotivo.addEventListener('click',()=>{
                a.cliques.push('Motivo 1');
                observacoesMotivo.push({data:data.value,complemento:complemento.value});
                a.ajax(()=>{
                    rotuloMotivo.textContent=MOTIVO;
                    inputMotivo.value=opcoes.motivoDivergente?'2':'1';
                    inputMotivo.options=opcoes.motivoSemOpcaoNativa?[]:[{textContent:opcoes.motivoDivergente?'2 - OUTRO MOTIVO':MOTIVO}];
                    inputMotivo.selectedIndex=opcoes.motivoSemOpcaoNativa?-1:0; painelMotivo.style.display='none';
                    if(opcoes.alterarComplementoMotivo) complemento.value='ALTERADO';
                },Boolean(opcoes.erroAjaxMotivo));
            });
            painelMotivo.append(opcaoMotivo); form.append(rotuloMotivo,painelMotivo,inputMotivo);
        }
        form.append(a.botao('Finalizar')); a.body.append(form);
    }
    if(opcoes.retomada) telaAse(opcoes.retomada);
    else {
        const form=a.el('form');
        const processo=new a.Input('formPasso1:processo');
        let grade = null;
        if (opcoes.gradeInscricao || opcoes.gradeGenerica || opcoes.preAdicionados) {
            grade = gradeInscricao(opcoes.preAdicionados || [], !opcoes.gradeGenerica);
        }
        form.append(processo,a.botao('Adicionar',()=>a.ajax(()=>{
            if(opcoes.semIdentidade) return;
            const render = () => {
                const titulo=opcoes.outroEleitor?OUTRO:TITULO;
                if(grade) {
                    grade.remove(); grade=gradeInscricao(opcoes.multiplos ? [titulo, OUTRO] : [titulo], !opcoes.gradeGenerica); form.append(grade);
                } else form.append(a.tituloExibido(titulo));
            };
            if(opcoes.atrasoDomAdd) a.agendar(render,opcoes.atrasoDomAdd); else render();
        },opcoes.erroAjax,opcoes.ajaxLento?30000:(opcoes.atrasoAdd??300))),a.botao('Continuar',()=>a.ajax(()=>telaAse(opcoes.tituloDepoisContinuar||TITULO))));
        if(grade) form.append(grade);
        a.body.append(form);
    }
    return {a, observacoesMotivo, get data(){return data;}, get complemento(){return complemento;}, get rotulo(){return rotulo;}, get rotuloMotivo(){return rotuloMotivo;}};
}

test('metadados: nome, versão, licença e namespace', () => {
    assert.match(fonte,/^\/\/ @name\s+INFODIP - Lançar ASE 370$/m);
    assert.match(fonte,/^\/\/ @version\s+2\.4\.1$/m);
    assert.match(fonte,/^\/\/ @namespace\s+ramon\.tre-ce\.automacao$/m);
    assert.match(fonte,/^\/\/ @license\s+MIT$/m);
});

test('arquivos JS e TXT são idênticos', () => {
    assert.deepEqual(fs.readFileSync(path.join(__dirname,'..','infodip-ase-370.user.js')),fs.readFileSync(path.join(__dirname,'..','infodip-ase-370.user.txt')));
});

test('INFODIP: cada comunicação conserva seus próprios dados; releitura no clique', () => {
    const a=ambiente('infodip.tse.jus.br');
    criarComunicacao(a,TITULO,DATA,'PRIMEIRA');
    const segunda=criarComunicacao(a,OUTRO,'01/03/2024','ANTIGO');
    a.rodar();
    const botoes=a.document.querySelectorAll('[data-ramon-ase-botao]');
    assert.equal(botoes.length,2);
    segunda.campo.value='COMPLEMENTO ATUAL';
    botoes[1].click();
    const ops=[...a.banco.values()].map(JSON.parse);
    assert.equal(ops.length,1);
    assert.deepEqual({titulo:ops[0].titulo,data:ops[0].data,complemento:ops[0].complemento},{titulo:OUTRO,data:'01/03/2024',complemento:'COMPLEMENTO ATUAL'});
    assert.equal(a.abas.length,1);
    assert.ok(!JSON.stringify(a.logs).includes(OUTRO));
});

test('INFODIP: data impossível é rejeitada sem abrir aba', () => {
    const a=ambiente('infodip.tse.jus.br'); criarComunicacao(a,TITULO,'31/02/2024',''); a.rodar();
    a.document.querySelector('[data-ramon-ase-botao]').click();
    assert.equal(a.abas.length,0); assert.equal(a.banco.size,0); assert.equal(a.alertas.length,1);
});

test('INFODIP: título alterado dinamicamente é relido; botões não duplicam', async () => {
    const a=ambiente('infodip.tse.jus.br'); const c=criarComunicacao(a,TITULO,DATA,''); a.rodar();
    c.span.textContent=`Título Eleitoral: ${OUTRO}`; a.notificar(); await a.drenar();
    const botoes=a.document.querySelectorAll('[data-ramon-ase-botao]'); assert.equal(botoes.length,1);
    botoes[0].click(); assert.equal(JSON.parse([...a.banco.values()][0]).titulo,OUTRO);
});

test('INFODIP: data ausente não é transferida', () => {
    const a=ambiente('infodip.tse.jus.br'); criarComunicacao(a,TITULO,'',''); a.rodar();
    a.document.querySelector('[data-ramon-ase-botao]').click();
    assert.equal(a.abas.length,0); assert.equal(a.banco.size,0);
});

test('INFODIP: contexto ambíguo não associa título a dados de outro eleitor', () => {
    const a=ambiente('infodip.tse.jus.br'); const c=criarComunicacao(a,TITULO,DATA,'');
    c.bloco.append(a.el('span',`Título Eleitoral: ${OUTRO}`,{class:'fontBlack'}));
    a.rodar(); assert.equal(a.document.querySelectorAll('[data-ramon-ase-botao]').length,0);
});

test('INFODIP: elimina operação expirada sem afetar outra chave', () => {
    const a=ambiente('infodip.tse.jus.br');
    a.banco.set(CHAVE,JSON.stringify({titulo:TITULO,data:DATA,criadaEm:a.agora-3600001}));
    a.banco.set('outra-configuracao','preservada'); a.rodar();
    assert.ok(!a.banco.has(CHAVE)); assert.equal(a.banco.get('outra-configuracao'),'preservada');
});

test('ELO22: fluxo completo, textarea, data reconstruída e confirmação final manual', async () => {
    const x=prepararElo({recriarData:true}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Adicionar','Continuar','Abrir ASE','ASE 370','Abrir Motivo','Motivo 1']);
    assert.equal(x.data.value,DATA); assert.equal(x.complemento.value,' INFODIP TESTE ');
    assert.equal(x.a.banco.has(CHAVE),false); assert.equal(x.a.eventosAjax.size,0);
});

test('ELO22: complemento vazio não apaga valor existente', async () => {
    const x=prepararElo({semComplemento:true,ocultarAse:true}); x.a.rodar(); await x.a.drenar();
    assert.equal(x.complemento.value,'Valor existente'); assert.equal(x.a.banco.has(CHAVE),false);
});

test('ELO22: fallback de DOM permite concluir sem eventos globais do jQuery', async () => {
    const x=prepararElo({semJQuery:true}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Adicionar','Continuar','Abrir ASE','ASE 370','Abrir Motivo','Motivo 1']);
    assert.equal(x.data.value,DATA); assert.ok(!x.a.banco.has(CHAVE));
});

test('ELO22: AJAX falhou após Adicionar, não avança para Continuar', async () => {
    const x=prepararElo({erroAjax:true}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Adicionar']); assert.ok(x.a.banco.has(CHAVE)); assert.equal(x.a.eventosAjax.size,0);
});

test('ELO22: tempo limite AJAX não é tratado como sucesso', async () => {
    const x=prepararElo({ajaxLento:true}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Adicionar']); assert.ok(x.a.banco.has(CHAVE)); assert.equal(x.a.eventosAjax.size,0);
});

test('ELO22: sem evidência de identidade ou eleitor divergente, interrompe', async () => {
    for(const op of [{semIdentidade:true},{outroEleitor:true}]) {
        const x=prepararElo(op); x.a.rodar(); await x.a.drenar();
        assert.deepEqual(x.a.cliques,['Adicionar']); assert.ok(x.a.banco.has(CHAVE));
    }
});

test('ELO22: retomada exige identidade comprovada, sem adicionar novamente', async () => {
    const ok=prepararElo({retomada:TITULO}); ok.a.rodar(); await ok.a.drenar();
    assert.deepEqual(ok.a.cliques,['Abrir ASE','ASE 370','Abrir Motivo','Motivo 1']); assert.ok(!ok.a.banco.has(CHAVE));
    const erro=prepararElo({retomada:OUTRO}); erro.a.rodar(); await erro.a.drenar();
    assert.deepEqual(erro.a.cliques,[]); assert.ok(erro.a.banco.has(CHAVE));
});

test('ELO22: identidade divergente após Continuar impede seleção do ASE', async () => {
    const x=prepararElo({tituloDepoisContinuar:OUTRO}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Adicionar','Continuar']); assert.ok(x.a.banco.has(CHAVE));
});

test('ELO22: não corta complemento maior que o limite do campo', async () => {
    const x=prepararElo({limite:3}); x.a.rodar(); await x.a.drenar();
    assert.equal(x.complemento.value,''); assert.ok(x.a.banco.has(CHAVE));
});

test('ELO22: operação em outra aba não é executada novamente', async () => {
    const x=prepararElo({bloqueio:true}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,[]); assert.ok(x.a.banco.has(CHAVE)); assert.equal(x.a.eventosAjax.size,0);
});

test('ELO22: confirma a coluna Inscrição da grade real observada no passo 1', async () => {
    const x=prepararElo({gradeInscricao:true}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Adicionar','Continuar','Abrir ASE','ASE 370','Abrir Motivo','Motivo 1']);
    assert.equal(x.data.value,DATA); assert.ok(!x.a.banco.has(CHAVE));
});

test('ELO22: retomada da grade já preenchida evita adicionar novamente', async () => {
    const x=prepararElo({preAdicionados:[TITULO]}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Continuar','Abrir ASE','ASE 370','Abrir Motivo','Motivo 1']); assert.ok(!x.a.banco.has(CHAVE));
});

test('ELO22: inscrição divergente ou múltiplas linhas da grade bloqueiam o avanço', async () => {
    for(const opcoes of [{preAdicionados:[OUTRO]},{preAdicionados:[TITULO,OUTRO]},{preAdicionados:[TITULO,TITULO]},{gradeInscricao:true,multiplos:true}]) {
        const x=prepararElo(opcoes); x.a.rodar(); await x.a.drenar();
        assert.deepEqual(x.a.cliques,opcoes.preAdicionados?[]:['Adicionar']); assert.ok(x.a.banco.has(CHAVE));
    }
});

test('ELO22: coluna Inscrição de outra grade não comprova a identidade', async () => {
    const x=prepararElo({gradeGenerica:true}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Adicionar']); assert.ok(x.a.banco.has(CHAVE));
});

test('ELO22: duração virtual do fluxo comum, com quatro respostas AJAX de 300 ms', async () => {
    const x=prepararElo({gradeInscricao:true}); x.a.rodar(); await x.a.drenar();
    assert.ok(x.a.tempoConclusao !== null);
    assert.ok(x.a.tempoConclusao < 5000, `Regressão no tempo virtual: ${x.a.tempoConclusao} ms`);
    console.log(`Tempo virtual até concluir: ${x.a.tempoConclusao} ms`);
});

test('ELO22: sem eventos AJAX, aguarda a inscrição mesmo após a janela de 450 ms', async () => {
    const x=prepararElo({gradeInscricao:true,semJQuery:true,atrasoAdd:1200});
    x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Adicionar','Continuar','Abrir ASE','ASE 370','Abrir Motivo','Motivo 1']);
    assert.ok(!x.a.banco.has(CHAVE));
});

test('ELO22: espera o DOM da inscrição mesmo quando o AJAX termina primeiro', async () => {
    const x=prepararElo({gradeInscricao:true,atrasoDomAdd:900}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Adicionar','Continuar','Abrir ASE','ASE 370','Abrir Motivo','Motivo 1']);
    assert.ok(!x.a.banco.has(CHAVE));
});

test('ELO22: a fila ocupada impede avanço antes da recriação tardia da data', async () => {
    const x=prepararElo({recriarData:true,atrasoRecriarData:1200}); x.a.rodar(); await x.a.drenar();
    assert.equal(x.data.value,DATA); assert.equal(x.complemento.value,' INFODIP TESTE ');
    assert.ok(!x.a.banco.has(CHAVE));
});

test('ELO22: divergência entre o rótulo do ASE e a opção nativa impede conclusão', async () => {
    for (const opcoes of [
        {valorInternoAse:'999',nomeOpcaoAse:'999 - Teste'},
        {rotuloAse:'999 - Teste'},
        {valorInternoAse:'',nomeOpcaoAse:'Selecione'}
    ]) {
        const x=prepararElo(opcoes); x.a.rodar(); await x.a.drenar();
        assert.equal(x.a.tempoConclusao,null);
        assert.equal(x.data.value,'');
        assert.ok(x.a.banco.has(CHAVE));
    }
});

test('ELO22: identificador interno diferente do código é válido se opção e rótulo conferem', async () => {
    const x=prepararElo({valorInternoAse:'12345',nomeOpcaoAse:'370 - Teste'}); x.a.rodar(); await x.a.drenar();
    assert.ok(x.a.tempoConclusao!==null); assert.equal(x.data.value,DATA); assert.ok(!x.a.banco.has(CHAVE));
});

test('ELO22: seleciona a opção exata de Motivo/Forma após data e complemento', async () => {
    const x=prepararElo({gradeInscricao:true,recriarData:true}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.observacoesMotivo,[{data:DATA,complemento:' INFODIP TESTE '}]);
    assert.equal(x.rotuloMotivo.textContent,MOTIVO);
    assert.deepEqual(x.a.cliques,['Adicionar','Continuar','Abrir ASE','ASE 370','Abrir Motivo','Motivo 1']);
    assert.ok(x.a.tempoConclusao!==null); assert.ok(!x.a.banco.has(CHAVE));
});

test('ELO22: seleciona Motivo/Forma mesmo quando não há complemento na origem', async () => {
    const x=prepararElo({semComplemento:true}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.observacoesMotivo,[{data:DATA,complemento:'Valor existente'}]);
    assert.equal(x.rotuloMotivo.textContent,MOTIVO); assert.ok(x.a.tempoConclusao!==null);
});

test('ELO22: motivo já corretamente selecionado não gera cliques adicionais', async () => {
    const x=prepararElo({motivoJaSelecionado:true}); x.a.rodar(); await x.a.drenar();
    assert.deepEqual(x.a.cliques,['Adicionar','Continuar','Abrir ASE','ASE 370']);
    assert.ok(x.a.tempoConclusao!==null); assert.ok(!x.a.banco.has(CHAVE));
});

test('ELO22: motivo ausente, ID incorreto ou texto divergente interrompem o fluxo', async () => {
    for(const opcoes of [{semMotivo:true},{idMotivoErrado:true},{textoMotivo:'1 - OUTRO MOTIVO'}]) {
        const x=prepararElo(opcoes); x.a.rodar(); await x.a.drenar();
        assert.ok(!x.a.cliques.includes('Motivo 1')); assert.equal(x.a.tempoConclusao,null);
        assert.ok(x.a.banco.has(CHAVE));
    }
});

test('ELO22: divergência nativa ou falha AJAX no motivo impede conclusão', async () => {
    for(const opcoes of [{motivoDivergente:true},{motivoSemOpcaoNativa:true},{erroAjaxMotivo:true}]) {
        const x=prepararElo(opcoes); x.a.rodar(); await x.a.drenar();
        assert.ok(x.a.cliques.includes('Motivo 1')); assert.equal(x.a.tempoConclusao,null);
        assert.ok(x.a.banco.has(CHAVE));
    }
});

test('ELO22: nova atualização após motivo exige revalidar o complemento', async () => {
    const x=prepararElo({alterarComplementoMotivo:true}); x.a.rodar(); await x.a.drenar();
    assert.equal(x.complemento.value,'ALTERADO'); assert.equal(x.a.tempoConclusao,null);
    assert.ok(x.a.banco.has(CHAVE));
});
