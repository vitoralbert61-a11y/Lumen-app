# Lumen: fotos e backup no seu Umbrel

O Lumen é uma galeria de fotos que fica no seu Raspberry Pi, no estilo do Google Fotos. Ele abre no navegador do celular ou do PC, em casa ou fora dela pelo Tailscale. Com o app Android, o celular manda sozinho as fotos novas para o Pi.

**O que ele faz**
- Mostra a **linha do tempo** separada por dia, com um trilho na lateral para rolar rápido pelos meses.
- Mostra **"Neste dia"**, com fotos da mesma data em anos anteriores.
- Abre as fotos em tela cheia com **gestos**: deslizar para os lados, pinça e toque duplo para dar zoom, arrastar para baixo para fechar. Os vídeos tocam no próprio player.
- Tem **álbuns**, **favoritos**, aba de **vídeos** e **pastas**. As pastas são as mesmas que você vê no app Arquivos do Umbrel.
- Tem uma **lixeira**: o que você apaga fica lá por 30 dias antes de sumir de vez.
- **Busca** por data ("dezembro 2024", "25/12"), pasta, nome do arquivo ou celular.
- **Envia fotos pelo navegador** pelo botão ⬆ ou arrastando os arquivos para a página.
- **Não guarda repetidas**: uma foto que já existe não é gravada de novo, mesmo com outro nome.
- Lê a data e a câmera da foto (EXIF), a localização (abre no mapa) e fotos **HEIC**.
- A cada 30 minutos procura sozinho fotos novas que você colocou na pasta.

**Onde ficam os arquivos**
- As fotos ficam em `~/umbrel/home/Fotos`, que é a pasta **Fotos** do app Arquivos. Você pode organizar como quiser lá dentro.
  - O que vem do app do celular vai para `Fotos/Celular/<nome do celular>/ano/mês/`.
  - O que você envia pelo navegador vai para `Fotos/Enviadas/ano/mês/`.
  - A lixeira fica em `Fotos/.lixeira`.
- O banco de dados e as miniaturas ficam em `~/lumen-data`. Se essa pasta for apagada, o Lumen monta tudo de novo a partir das fotos. Só os álbuns e os favoritos se perdem.

---

## Instalação no Umbrel (uma vez só)

O processo é o mesmo do Sonora.

### 1. Copie a pasta para o Pi
Descompacte o `lumen.zip` no PC. No **PowerShell**, dentro da pasta onde ele foi descompactado, rode:
```powershell
scp -r lumen umbrel@192.168.0.249:~/
```
Fora de casa, troque o IP pelo IP do Tailscale (o que começa com `100.`).

### 2. Entre no Pi e crie as pastas
```powershell
ssh umbrel@192.168.0.249
```
```bash
mkdir -p ~/umbrel/home/Fotos ~/lumen-data
```

### 3. Suba o app
```bash
cd ~/lumen
sudo docker compose up -d --build
```
Na primeira vez a montagem leva alguns minutos, porque ele baixa o Node e o ffmpeg.

### 4. Abra
- **Em casa:** http://192.168.0.249:4700
- **Fora de casa** (com o Tailscale ligado): `http://IP-DO-TAILSCALE:4700`

Ele **liga sozinho** quando o Pi reinicia.

---

## Fotos que você já tem
Copie as fotos para a pasta **Fotos** pelo app Arquivos do Umbrel ou pela rede, com as subpastas que quiser. Depois, em **Ajustes**, toque em **Procurar**.

O Pi precisa de um tempo para criar as miniaturas. Com milhares de fotos, isso pode levar algumas horas, e o andamento aparece em Ajustes. As fotos já aparecem enquanto isso, e as que você abrir são preparadas primeiro.

## Senha (opcional)
No `docker-compose.yml`, preencha `APP_PASSWORD=suasenha` e rode `sudo docker compose up -d` de novo.

## Atualizar
Copie a pasta nova por cima, como no passo 1, e rode:
```bash
cd ~/lumen && sudo docker compose up -d --build
```
As fotos, os álbuns e os favoritos não se perdem.

## Comandos úteis
```bash
sudo docker logs -f lumen        # ver o que está acontecendo
sudo docker compose restart      # reiniciar
sudo docker compose down         # parar (as fotos ficam)
```

## Problemas comuns
| Sintoma | Causa provável |
|---|---|
| A página não abre | A porta 4700 está ocupada. Troque `"4700:4700"` por `"4710:4700"` no compose. |
| Nenhuma foto aparece | O caminho da pasta está errado. Veja com `sudo docker logs lumen`. |
| Erro ao enviar ou apagar | Falta permissão na pasta. Rode `sudo chown -R 1000:1000 ~/umbrel/home/Fotos ~/lumen-data`. |
| Vídeo não toca no navegador | Alguns vídeos (HEVC do iPhone, por exemplo) não abrem no Chrome. Use o botão de baixar. |
