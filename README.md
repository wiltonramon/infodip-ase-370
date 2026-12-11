# INFODIP → Lançar ASE (CAD-ELO)

Script de usuário para auxiliar o lançamento do **ASE 370 (Cessação do Impedimento/Suspensão)** no CAD-ELO a partir de comunicações de **Extinção de Punibilidade** do INFODIP.

**Versão:** 2.2.0 | **Autor:** Ramon Machado | **Licença:** MIT

## Instalação

1. Instale um gerenciador de scripts de usuário compatível, como o Tampermonkey.
2. Acesse a [página do script no Greasy Fork](https://greasyfork.org/pt-BR/scripts/597676-infodip-lan%C3%A7ar-ase-cad-elo) e instale-o.
3. Acesse o INFODIP e o CAD-ELO com sua conta autorizada.

Também é possível utilizar o [arquivo JavaScript](infodip-ase-370.user.js) ou a [cópia em texto](infodip-ase-370.user.txt). A versão TXT contém o mesmo código e pode ser copiada para o editor do gerenciador de scripts.

## Funcionalidades

- Identifica comunicações de Extinção de Punibilidade no INFODIP.
- Exibe o botão **Incluir ASE 370** junto ao título eleitoral nas comunicações compatíveis.
- Captura o título eleitoral e a data da ocorrência, além do complemento quando preenchido.
- Abre a tela de lançamento no CAD-ELO em uma nova aba.
- Preenche o título, aciona **Adicionar** e **Continuar**, seleciona o ASE 370 e preenche a data da ocorrência e o complemento, quando houver.
- Acompanha as atualizações AJAX do PrimeFaces e valida a disponibilidade dos controles antes de avançar.
- Isola as operações por aba, permite retomar a automação após recarregamento e sinaliza eventuais falhas.

**O script não executa a confirmação final do lançamento.** Confira os dados, a comunicação de origem e o histórico do eleitor antes de concluir manualmente o procedimento no CAD-ELO.

## Requisitos e compatibilidade

- Acesso autorizado aos sistemas INFODIP e CAD-ELO do TSE.
- Navegador compatível com um gerenciador de scripts que disponibilize as APIs `GM_setValue`, `GM_getValue`, `GM_deleteValue` e `unsafeWindow`.
- O funcionamento depende da estrutura das páginas dos sistemas e pode exigir adaptações após mudanças de interface.

## Privacidade e responsabilidade

A automação transfere informações entre as abas usando o armazenamento do gerenciador de scripts. Não inclui serviço externo de envio dos dados eleitorais. Utilize apenas em ambiente autorizado e observe as normas institucionais e de proteção de dados aplicáveis. Não publique títulos eleitorais, documentos, dados pessoais ou capturas de telas reais em issues.

Este é um projeto independente, sem vínculo oficial com o TSE ou com o TRE.

## Arquivos

| Arquivo | Finalidade |
| --- | --- |
| `infodip-ase-370.user.js` | Código de referência para publicação e sincronização |
| `infodip-ase-370.user.txt` | Cópia idêntica em texto para instalação manual |
| `README.md` | Documentação |
| `LICENSE` | Licença MIT |

## Sincronização com o Greasy Fork

Use o GitHub como fonte de referência. Para sincronizar a publicação existente no Greasy Fork, configure a URL de origem:

```text
https://raw.githubusercontent.com/wiltonramon/infodip-ase-370/main/infodip-ase-370.user.js
```

Na administração do script no Greasy Fork, selecione a sincronização automática por URL ou por webhook, conforme a opção disponível. O webhook de push pode ser configurado nas opções do repositório GitHub com as informações apresentadas pelo Greasy Fork. Consulte a [documentação oficial](https://greasyfork.org/en/help/api).

Ao atualizar o script, incremente o metadado `@version` nas duas cópias e mantenha os arquivos JS e TXT idênticos. Preserve o `@name` e o `@namespace` para manter a identidade da instalação.

## Histórico resumido

- **2.2.0:** transferência do complemento preenchido no INFODIP para o CAD-ELO.
- **2.1.1:** botão renomeado para Incluir ASE 370.
- **2.1:** correção da sequência de eventos e confirmação das etapas.
- **2.0:** máquina de estados e sincronização com AJAX.
- **1.1:** isolamento das operações abertas em abas distintas.

## Licença

Distribuído sob a [Licença MIT](LICENSE).

Copyright (c) 2026 Ramon Machado.
