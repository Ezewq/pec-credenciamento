# Prêmio Esporte Ceará · Credenciamento

Aplicativo de demonstração para emitir credenciais, registrar chegadas e controlar a chamada na TV. O GitHub guarda o código. Durante o ensaio, um notebook executa o servidor e os aparelhos acessam a mesma base pelo Wi-Fi local.

## Abrir no Antigravity em outro computador

Instale Git e Node.js 22 ou superior. No terminal, clone o projeto:

```sh
git clone https://github.com/Ezewq/PEC-credenciamento.git
cd PEC-credenciamento
```

No Antigravity, abra a **pasta clonada**, onde está o arquivo `package.json`. No terminal dessa pasta:

```sh
npm ci
npm start
```

Abra [o credenciamento neste computador](http://localhost:8765/#recepcao). Mantenha o terminal aberto enquanto usa a demo; para encerrar, pressione **Ctrl+C**. A primeira instalação precisa de internet. No Windows, o atalho **Abrir demo.cmd** também inicia o sistema para a equipe de operação. Para desenvolver e rodar os testes, use a instalação completa com `npm ci`.

## Fazer o primeiro ensaio

1. Em [Credenciais](http://localhost:8765/#credenciais), clique em **Importar autoridades** e selecione uma planilha `.xlsx` com os cabeçalhos **Nome** e **Cargo**. Confira a amostra, escolha dourado ou prata e confirme o lote. Baixe o PDF definitivo para enviar à autoridade. A amostra serve apenas para revisar a arte.
2. Deixe o [Cerimonial](http://localhost:8765/#cerimonial) aberto em outra tela. Na recepção, use **Ler QR Code**, informe o posto e o operador e leia o convite. Sem câmera, use **Ler imagem do QR** com o PNG baixado na galeria.
3. Confira o nome e o cargo no aviso do cerimonial. Uma segunda leitura mostra **Já credenciado**. Para repetir o ensaio, use **Voltar para não presente** na recepção. Consulte o posto, o operador e o dispositivo em **Credenciais → Histórico**.
4. Abra o [Controle de chamada](http://localhost:8765/#controle) e a [TV](http://localhost:8765/#tv). Escolha a federação e a categoria. Com todos os indicados do grupo presentes, use **Preparar** e **Chamar ao palco**. A TV exibe o grupo e a orientação. Os nomes ficam nas telas da equipe.

**No celular**, acesse o endereço do notebook na rede do evento. Cada aparelho que abre `localhost` procura um servidor nele próprio. A câmera no Wi-Fi requer HTTPS com certificado confiável. O passo a passo de HTTPS, envio dos convites e ensaio sem internet está no [guia de operação](Opera%C3%A7%C3%A3o%20da%20demo.md).

## Continuar o desenvolvimento

| Onde trabalhar | Responsabilidade atual |
|---|---|
| `servidor.cjs` | Servir a interface e a API, persistir a base, confirmar presença, impedir duplicação e validar a chamada. |
| `index.html`, `style.css`, `app.js` | Navegação, experiência mobile, painéis da recepção, cerimonial, controle e TV. |
| `vip.js` | Identificação do posto, câmera, importação de autoridades, galeria e histórico. |
| `credenciais.cjs`, `assets/` | Gerar QR, PDF, ZIP e planilha; preservar os modelos de convite, logos e fontes locais. |
| `demo.test.cjs`, `interface.test.cjs` | Testar a API e o fluxo da planilha ao QR do PDF em duas estações simuladas. |

**Ao voltar em outro dispositivo**, comece com `git status`. Se a cópia local estiver limpa e em `main`, rode `git pull --ff-only`. Faça as alterações em uma branch de trabalho e publique os commits para que fiquem disponíveis no próximo dispositivo. Execute `npm ci` quando mudar o arquivo de dependências.

O clone cria sua própria base de demonstração na primeira execução. **Cadastros, QR já emitidos e presenças pertencem à base local** (`presencas-demo.json`). Para continuar **o mesmo evento** em outro notebook, encerre o servidor de origem, faça uma cópia privada da base e use-a no destino antes de iniciar o servidor. Isso preserva os códigos dos PDFs já enviados. Mantenha apenas um notebook como base ativa do evento. A edição do código em outro computador independe dessa transferência.

### Validar uma alteração

```sh
npm test
npm run test:interface
```

O primeiro comando verifica presença, duplicidade, reversão e exportações em uma base temporária. O segundo usa **Microsoft Edge** e o executável **pdftoppm** do Poppler no PATH para ler o convite renderizado e verificar o aviso no cerimonial. Com Chrome instalado, pode-se definir `TEST_BROWSER=chrome`. O ensaio final precisa usar convite impresso, câmera física de Android e iPhone e a TV do local.

### Próxima etapa acordada

A demo atual usa **JavaScript, Node.js e um arquivo JSON local**. Ela funciona sem internet enquanto os aparelhos alcançarem o notebook. A identificação do operador é declarada; use a demo em rede de ensaio restrita.

Para a versão real, a direção aprovada é **TypeScript + React/Vite**, com **SQLite no notebook**, **Supabase** para autenticação, dados e sincronização e **Vercel** para o painel administrativo. A fila persistente por celular deve distinguir uma chegada salva no aparelho de uma presença confirmada pela base. Essas integrações ainda precisam ser implementadas e validadas. Preserve os QR já emitidos em qualquer migração de dados.

**Texto para iniciar a próxima conversa no Antigravity:**

> Leia o README e o guia de operação. Rode os testes da demo e me diga quais passaram. Quero continuar a partir do código existente. Preserve as cinco categorias, os nomes no credenciamento, os avisos exclusivos de autoridades, a TV sem nomes e a rastreabilidade por posto, dispositivo e operador. Antes de migrar os dados, valide que um PDF de convite emitido pela versão anterior ainda registra exatamente uma presença.
