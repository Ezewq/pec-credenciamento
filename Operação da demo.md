# Operação local do Prêmio Esporte Ceará

No notebook Windows com Node.js 22 ou superior, abra **Abrir demo.cmd** (ou execute `npm run build` seguido de `npm start`). Na primeira execução na máquina, o comando instala dependências (se necessário) e compila o projeto. Depois, mantenha o notebook e os aparelhos no mesmo Wi-Fi.

## Modos de execução

- **Ensaio (`DEMO_MODE=1`, padrão):** cria `evento.sqlite` com dados de demonstração e permite usar **Voltar para não presente**.
- **Evento oficial (`DEMO_MODE=0`):** cria `evento-producao.sqlite` vazio (sem nomes fictícios) e desativa reversões no servidor:

```powershell
$env:DEMO_MODE = '0'
$env:EVENT_DB = 'evento-oficial.sqlite'
& '.\Abrir demo.cmd'
```

- **Migrar base JSON anterior preservando tokens:**

```powershell
npm run migrate:json -- presencas-demo.json evento-oficial.sqlite
```

## Preparar os arquivos

1. **Autoridades (VVIP / VIP):** em **Credenciais → Importar autoridades**, selecione uma planilha `.xlsx` com colunas `Nº`, `Setor / Vaga autorizada`, `Nome completo`, `Cargo / Função`, `Contato (opcional)` e `Categoria` (ou apenas `Nome` e `Cargo`). Linhas com `Very Vip` usam o modelo **Dourado** e `VIP` o modelo **Prata**. Revise a prévia, ajuste nome/cargo/ID ou desmarque linhas se preciso, abra **Ver convite** para conferir a arte e clique em **Confirmar lote**.
2. **Indicados (atletas e técnicos):** em **Credenciais → Importar indicados**, selecione uma `.xlsx` com `Nome`, `Federação` e `Categoria` (uma das 5 categorias oficiais). Indicados recebem QR Code e planilha, mas não geram exibível VVIP/VIP.
3. Na galeria, use **Editar** em qualquer autoridade para corrigir nome, cargo, ID ou modelo sem invalidar o QR já enviado. Baixe PDF individual, QR PNG, lote ZIP (exclusivo de autoridades) ou planilha com QR.

## Usar a câmera e o PWA na rede do evento

A TI deve reservar o endereço do notebook, disponibilizar um nome local que resolva mesmo sem internet, permitir comunicação entre os aparelhos e fornecer um certificado PEM confiável para esse nome e sua chave PEM. No PowerShell, configure antes de abrir:

```powershell
$env:EVENT_HOST = 'nome-local-do-evento'
$env:TLS_CERT = 'C:\evento\certificado-com-cadeia.pem'
$env:TLS_KEY = 'C:\evento\chave.pem'
$env:PORT = '8765'
& '.\Abrir demo.cmd'
```

Reinicie a instância HTTP antes de iniciar a HTTPS na mesma porta. Acesse pelo nome coberto pelo certificado, inclusive no celular: isso ativa a câmera e o **PWA offline** (permitindo até recarregar a página durante quedas momentâneas do Wi-Fi). Em HTTP por IP na rede, o aparelho ainda mantém a fila enquanto a aba permanecer aberta, e a leitura de QR pode usar **Ler imagem do QR** ou credenciamento manual.

## Ensaio de ponta a ponta

1. Abra **Cerimonial** em outra tela com os avisos de autoridades ativos.
2. Na recepção, identifique posto e operador, abra **Ler QR Code** e leia o convite. Confira no aviso do cerimonial e em **Credenciais → Histórico**.
3. Leia novamente em outro posto para validar **Já credenciado**. Teste um atleta/técnico: ele atualiza a lista sem aviso em tela inteira.
4. Desconecte temporariamente o Wi-Fi de um celular já carregado em HTTPS/`localhost`, faça um credenciamento e confirme o estado **Salvo no aparelho · aguardando base**. Reconecte o Wi-Fi e confirme a sincronização automática para **✓ Presente**.
5. Antes do evento, valide com **Android e iPhone físicos** e na TV do local (`#tv` — conferindo que nenhum nome individual aparece na TV).
