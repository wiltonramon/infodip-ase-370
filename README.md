# INFODIP - Lançar ASE 370

Script de usuário para auxiliar o lançamento do **ASE 370 (Cessação do Impedimento/Suspensão)** no ELO22 a partir de comunicações de **Extinção de Punibilidade** do INFODIP.

**Versão:** 2.4.1 | **Autor:** Ramon Machado | **Licença:** MIT

## Instalação

1. Instale um gerenciador de scripts de usuário compatível, como o Tampermonkey.
2. Acesse a [página do script no Greasy Fork](https://greasyfork.org/pt-BR/scripts/597676-infodip-lan%C3%A7ar-ase-cad-elo) e instale-o.
3. Acesse o INFODIP e o ELO22 com sua conta autorizada.

Também é possível utilizar o [arquivo JavaScript](infodip-ase-370.user.js) ou a [cópia em texto](infodip-ase-370.user.txt). A versão TXT contém o mesmo código e pode ser copiada para o editor do gerenciador de scripts.

## Funcionalidades

- Identifica comunicações de Extinção de Punibilidade no INFODIP.
- Exibe o botão **Incluir ASE 370** junto ao título eleitoral nas comunicações compatíveis.
- Captura o título eleitoral e a data da ocorrência, além do complemento quando preenchido.
- Abre a tela de lançamento no ELO22 em uma nova aba.
- Preenche o título, aciona **Adicionar** e **Continuar**, seleciona o ASE 370 e preenche a data da ocorrência e o complemento, quando houver.
- Após o complemento, seleciona o **Motivo/Forma: 1 - EXTINÇÃO DA CAUSA DE RESTRIÇÃO**, com conferência da opção selecionada.
- Acompanha as atualizações AJAX do PrimeFaces e valida a disponibilidade dos controles antes de avançar.
- Isola as operações por aba e utiliza bloqueio de execução para o mesmo identificador quando o navegador oferece a API Web Locks.
- Valida a associação dos dados da comunicação, a data da ocorrência e o título eleitoral exibido pelo ELO22 antes de prosseguir ou retomar uma operação.
- Interrompe a automação diante de dados ambíguos, identidade não confirmada, falhas AJAX ou controles indisponíveis.

**O script não executa a confirmação final do lançamento.** Confira os dados, a comunicação de origem e o histórico do eleitor antes de concluir manualmente o procedimento no ELO22.

## Requisitos e compatibilidade

- Acesso autorizado aos sistemas INFODIP e ELO22 do TSE.
- Navegador compatível com um gerenciador de scripts que disponibilize as APIs `GM_setValue`, `GM_getValue`, `GM_deleteValue`, `GM_listValues` e `unsafeWindow`.
- O funcionamento depende da estrutura das páginas dos sistemas e pode exigir adaptações após mudanças de interface.
- Se o ELO22 não exibir um título eleitoral identificável após Adicionar ou em uma retomada, a automação é interrompida para conferência manual. Isso evita prosseguir sem confirmar a identidade do eleitor.

## Privacidade e responsabilidade

A automação transfere informações entre as abas usando o armazenamento do gerenciador de scripts. Não inclui serviço externo de envio dos dados eleitorais. Utilize apenas em ambiente autorizado e observe as normas institucionais e de proteção de dados aplicáveis. Não publique títulos eleitorais, documentos, dados pessoais ou capturas de telas reais em issues.

As operações são descartadas após conclusão ou expiração. A validade é de uma hora a partir da criação; a limpeza de operações expiradas ocorre ao carregar o script. Os registros de progresso não incluem título eleitoral, data ou complemento.

Este é um projeto independente, sem vínculo oficial com o TSE ou com o TRE.

## Arquivos

| Arquivo | Finalidade |
| --- | --- |
| `infodip-ase-370.user.js` | Código de referência para publicação e sincronização |
| `infodip-ase-370.user.txt` | Cópia idêntica em texto para instalação manual |
| `README.md` | Documentação |
| `LICENSE` | Licença MIT |
| `tests/automation.test.cjs` | Testes automatizados com DOM e dados fictícios |

## Testes locais

Os testes não acessam os sistemas reais e não exigem dependências externas. Execute com Node.js:

```sh
node --check infodip-ase-370.user.js
node --test tests/automation.test.cjs
```

Antes de distribuir uma nova versão, verifique o comportamento em ambiente autorizado e mantenha a confirmação final sob responsabilidade do usuário.

## Sincronização com o Greasy Fork

Use o GitHub como fonte de referência. Para sincronizar a publicação existente no Greasy Fork, configure a URL de origem:

```text
https://raw.githubusercontent.com/wiltonramon/infodip-ase-370/main/infodip-ase-370.user.js
```

Na administração do script no Greasy Fork, selecione a sincronização automática por URL ou por webhook, conforme a opção disponível. O webhook de push pode ser configurado nas opções do repositório GitHub com as informações apresentadas pelo Greasy Fork. Consulte a [documentação oficial](https://greasyfork.org/en/help/api).

Ao atualizar o script, incremente o metadado `@version` nas duas cópias e mantenha os arquivos JS e TXT idênticos. Preserve o `@namespace` original. A partir da versão 2.3.0, o nome é **INFODIP - Lançar ASE 370**; verifique se o gerenciador atualiza a instalação existente em vez de manter duas cópias ativas.

## Histórico resumido

- **2.4.1:** dica de primeiro uso no botão Incluir ASE 370 com o caminho para Gerenciar ASE no ELO22.
- **2.4.0:** seleção automática do Motivo/Forma 1 (Extinção da Causa de Restrição) após o complemento, reutilizando a sincronização do seletor ASE e preservando a confirmação final manual.
- **2.3.3:** validação de consistência entre o código exibido e a opção nativa do seletor ASE, impedindo a conclusão quando os códigos divergem, sem alterar as esperas do fluxo normal.
- **2.3.2:** redução das esperas redundantes no ELO22; avanço condicionado à resposta AJAX e ao estado confirmado dos elementos; preservação da espera de segurança no fallback sem eventos.
- **2.3.1:** reconhecimento da coluna Inscrição da grade de eleitores do primeiro passo do ELO22 e retomada segura quando o eleitor correto já está adicionado.
- **2.3.0:** novo nome; refatoração dos auxiliares de preenchimento e sincronização; validação de contexto e identidade; tratamento de falhas AJAX; limpeza de operações expiradas; testes automatizados.
- **2.2.0:** transferência do complemento preenchido no INFODIP para o ELO22.
- **2.1.1:** botão renomeado para Incluir ASE 370.
- **2.1:** correção da sequência de eventos e confirmação das etapas.
- **2.0:** máquina de estados e sincronização com AJAX.
- **1.1:** isolamento das operações abertas em abas distintas.

## Licença

Distribuído sob a [Licença MIT](LICENSE).

Copyright (c) 2026 Ramon Machado.
