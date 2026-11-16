# Lumen para Android

App do Lumen, a galeria de fotos do Umbrel, com **backup automático** das fotos do celular.

## O que o app faz
- Abre a galeria do Lumen em tela cheia, como um app normal.
- Faz **backup automático** das fotos e vídeos das pastas que você escolher. A câmera vem marcada por padrão.
  - Roda sozinho a cada ~15 minutos e também quando você abre o app.
  - Pode esperar o Wi-Fi e/ou o carregador, se você ligar essas opções em **Ajustes**.
  - Não envia nada repetido, porque confere com o servidor antes de mandar.
  - Mantém a data, a câmera e a localização das fotos.
- Tem **dois endereços**: o de casa (`192.168.0.249:4700`) e o do Tailscale (`100.x.x.x:4700`). O app usa o que estiver respondendo e troca sozinho quando você sai de casa.
- Baixa fotos para **Imagens/Lumen** e **compartilha** direto no WhatsApp e em outros apps.

## Como gerar o APK
A cada envio para a branch `main`, a aba **Actions** do GitHub roda **"Gerar APK"**. Quando a execução ficar verde, baixe **Lumen-apk** em *Artifacts*, extraia e instale o `app-debug.apk`.

O APK é sempre assinado com a mesma chave (`app/lumen.keystore`), por isso as versões novas instalam por cima.

## Arquivos
- `MainActivity.java`: a tela (WebView), os endereços, baixar, compartilhar e a ponte com a página.
- `Backup.java`: lê as fotos do celular, confere com o servidor e envia.
- `BackupWorker.java`: roda o backup em segundo plano (WorkManager) com a notificação de progresso.
- `Server.java`: os endereços (casa e Tailscale), o login e as chamadas HTTP.
- `Store.java`: a lista do que já foi enviado.
