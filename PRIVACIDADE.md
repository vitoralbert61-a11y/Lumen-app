# Política de Privacidade do Lumen

Atualizada em 25 de dezembro de 2026. Desenvolvedor: Vitor Hugo Alberti Ribeiro. Contato: vitoralbert61@gmail.com

O Lumen é o app de uma galeria de fotos que roda **no servidor do próprio usuário**. O desenvolvedor não tem servidor para o app, não recebe suas fotos nem seus dados, não exibe anúncios e não usa ferramentas de análise ou rastreamento.

## O que o app acessa e para quê
- **Fotos e vídeos do celular:** para o backup das pastas que você escolher, para o servidor cujo endereço você informar. O backup vem desligado.
- **Localização gravada nas fotos:** enviada junto com cada foto, para a galeria mostrar os lugares. O app não lê a localização atual do celular.
- **Nome do aparelho:** enviado ao seu servidor para identificar qual celular fez o backup.
- **Endereço do servidor e login:** guardados no celular para conectar de novo.
- **Notificações:** avisar o andamento do backup e lembranças.

## Para onde os dados vão
Somente para o servidor que você configurar. Se o endereço usar `http://`, a conexão não é criptografada pelo app; use uma rede de confiança ou uma VPN (como o Tailscale) fora de casa.

Ao abrir o **mapa**, as imagens do mapa são baixadas do OpenStreetMap, que recebe o endereço IP do aparelho e a região visualizada.

## Apagar
Dados no celular: desinstale o app ou limpe os dados dele. Fotos e conta no servidor: apague pelo próprio servidor, que é seu. O app só apaga fotos do celular se você pedir, e o Android pede a sua confirmação.

## Excluir a conta e os dados
A conta (usuário e senha) e as fotos existem **somente no seu servidor**; o desenvolvedor não guarda nada.
1. **Um usuário:** o administrador abre Ajustes → Usuários no Lumen e apaga o usuário, escolhendo se os arquivos dele também são apagados.
2. **Tudo, incluindo o administrador:** desinstale o Lumen do seu servidor e apague as pastas de dados e de fotos.
3. **No celular:** desinstale o app ou limpe os dados dele.

Dúvidas: vitoralbert61@gmail.com

## Modo demonstração
Usa fotos de exemplo. Nada sai do celular.
