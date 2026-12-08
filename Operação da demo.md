# Credenciamento local do Prêmio Esporte Ceará

No notebook Windows com Node.js 22 ou superior, abra **Abrir demo.cmd**. A primeira instalação das dependências precisa de internet. Depois, mantenha o notebook e os aparelhos no mesmo Wi-Fi. A base da demo e o histórico ficam em `presencas-demo.json`. Use esta versão em rede de ensaio restrita: os postos são declarados, sem login.

## Preparar os arquivos
Em **Credenciais → Importar autoridades**, selecione uma planilha .xlsx com os cabeçalhos **Nome** e **Cargo** na primeira linha. A aba **Autoridades** tem preferência sobre a primeira aba. Confira possíveis duplicatas e abra **Ver convite** para revisar nomes e cargos. Escolha dourado ou prata e confirme o lote. O QR da amostra não vale para entrada. Na galeria, baixe o PDF individual, PNG do QR, ZIP de convites por grupo ou planilha com QR incorporado. O arquivo enviado ao convidado é suficiente.

## Usar a câmera na rede do evento
A TI deve reservar o endereço do notebook, disponibilizar um nome local que resolva mesmo sem internet, permitir comunicação entre os aparelhos e fornecer um certificado PEM confiável para esse nome e sua chave PEM. No PowerShell, configure os caminhos reais antes de abrir a demo:

```powershell
$env:EVENT_HOST = 'nome-local-do-evento'
$env:TLS_CERT = 'C:\evento\certificado-com-cadeia.pem'
$env:TLS_KEY = 'C:\evento\chave.pem'
$env:PORT = '8765'
& '.\Abrir demo.cmd'
```

Reinicie a instância HTTP antes de iniciar a HTTPS na mesma porta. Acesse pelo nome coberto pelo certificado, inclusive no celular. Em localhost, o navegador também permite testar a câmera. Em HTTP por IP na rede, use a imagem do QR ou o credenciamento manual. Mantenha as chaves fora da pasta compartilhada. O modo demo aceita reversões; definir `DEMO_MODE=0` desativa o botão e a operação no servidor.

## Ensaio com o arquivo enviado
1. Abra **Cerimonial** em outra tela e deixe os avisos de autoridades ativos.
2. Na recepção, identifique posto e operador, abra **Ler QR Code** e leia o convite no celular ou no papel. A confirmação aparece no leitor. Na galeria, **Histórico** mostra posto, identificador da instalação, operador, horário e método das operações recentes.
3. Leia novamente em outro posto. Confira **Já credenciado** e apenas um aviso de chegada. Teste um atleta e um técnico: eles atualizam a lista sem aviso em tela inteira.
4. Na recepção, use **Voltar para não presente** e releia o mesmo convite. A chegada e a reversão ficam registradas.
5. Repita com a internet desligada, mantendo o Wi-Fi local. Se o aparelho perder contato com o notebook, confira a presença e repita a leitura ao reconectar. Não existe fila offline no aparelho nesta etapa.
6. Antes de usar no evento, ensaie em **Android e iPhone físicos** e na TV do local. Confira foco, permissão da câmera, alcance do Wi-Fi e leitura do convite impresso no tamanho final.

Para verificar o serviço em uma base descartável, execute `npm test`. A base de ensaio é independente da lista oficial do evento.
