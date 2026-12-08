# Piloto de subsecuencias en la nube

Esto hace que las subsecuencias de Instantly funcionen **con el ordenador apagado**.
Corre en los servidores de GitHub cada 15 minutos. Es gratis con este uso.

## Qué hace

Cada 15 minutos:

1. Si alguien está marcado **«Interesado»** y no ha recibido aún el correo del vídeo
   → lo mete en la subsecuencia de interesados (vídeo → seguimiento → Calendly → cierre).
2. Si está marcado **«No interesado»** y no ha recibido la confirmación de baja
   → lo mete en la subsecuencia de bajas.
3. Si ya está dentro y **ha respondido** después del último correo que le llegó
   → lo saca, para que no reciba los siguientes.

Instantly no hace ninguna de las tres cosas por su cuenta.

## Cómo ponerlo en marcha (5 minutos, una sola vez)

### 1. Crea un repositorio privado en GitHub

- Entra en https://github.com/new
- Nombre: `climbuu-piloto` (o el que quieras)
- Marca **Private** (privado). Es importante: aunque la clave va en un secreto y
  no en el código, no hay motivo para que esto sea público.
- Crea el repositorio

### 2. Sube estos dos ficheros

Desde la web de GitHub, **Add file → Upload files**, y sube:

- `piloto_nube.mjs`
- la carpeta `.github/workflows/piloto.yml` — si la web no te deja subir carpetas,
  usa **Add file → Create new file**, escribe como nombre
  `.github/workflows/piloto.yml` (las barras crean las carpetas solas) y pega
  dentro el contenido de ese fichero.

### 3. Guarda la clave de Instantly como secreto

- En el repositorio: **Settings → Secrets and variables → Actions**
- **New repository secret**
- Nombre, exactamente: `INSTANTLY_API_KEY`
- Valor: tu clave de la API de Instantly
- **Add secret**

La clave queda cifrada en GitHub: no aparece en el código ni en los registros.

### 4. Pruébalo antes de dejarlo solo

- Pestaña **Actions** → «Piloto de subsecuencias Climbuu» → **Run workflow**
- **Marca la casilla de simulación** la primera vez: así solo informa de lo que haría,
  sin tocar nada
- Mira el registro. Debería decir algo como
  `leads 691 · por meter 0 · por sacar 0 ... nada que hacer`
- Si eso cuadra, vuelve a lanzarlo **sin** marcar la simulación

A partir de ahí corre solo cada 15 minutos.

### 5. Apaga el de tu ordenador

Para que no hagan el trabajo dos veces:

```powershell
schtasks /Delete /TN "Climbuu - piloto subsecuencias" /F
```

## Cosas que conviene saber

- **Cada cuánto corre de verdad.** Cada **20 minutos, de 8:00 a 20:00 (hora de
  Madrid), de lunes a viernes**. No corre de noche ni en fin de semana a propósito:
  las subsecuencias solo **envían** de 09:00 a 18:00 en días laborables, así que
  meter a alguien a las 3 de la mañana no adelanta su correo ni un minuto.
  Si necesitas que salga ya, lánzalo a mano: **Actions → Run workflow** (sin marcar
  la simulación).
- **Por qué no es cada 15 minutos a todas horas, que era lo de antes.** Medido el
  8 dic 2026: con ese cron pasaban de **6 a 24 horas** entre ejecuciones. El
  repositorio es privado, cada pasada duraba 130 s y el cron pedía 96 al día, o sea
  unos **8.600 minutos al mes contra los 2.000** que da el plan gratuito, y GitHub
  lo frenaba. Arreglado bajando la pasada a **17 s** (se baja solo el fichero que
  se ejecuta, sin historial, y sin `actions/setup-node`, que era la mayor parte del
  tiempo) y pidiendo solo las pasadas útiles: **unos 780 minutos al mes**.
  Si alguna vez vuelve a espaciarse, lo primero que hay que mirar es el consumo de
  minutos de Actions.
- **Si pasan 60 días sin actividad en el repositorio**, GitHub desactiva las tareas
  programadas y te avisa por correo. Basta con volver a activarlas.
- **Dónde ver qué ha hecho:** pestaña **Actions**, cada ejecución guarda su registro
  con las mismas líneas que el piloto local (`METIDO ...`, `SACADO ...`).
- **Si cambias los correos de las subsecuencias**, revisa las marcas del principio de
  `piloto_nube.mjs`: reconoce qué correo ha recibido cada lead por una frase de su
  cuerpo. Si reescribes esa frase, hay que actualizar la marca, o el lead recibiría el
  correo dos veces. **No lo compruebes a ojo**, ejecuta:

  ```powershell
  .\con_clave.ps1 probar_marcas_piloto.mjs
  ```

  Compara cada marca con el copy que hay vivo en Instantly y avisa si alguna no casa.
  Pasó de verdad el 8 de diciembre: al reescribir la subsecuencia, la marca del vídeo
  dejó de reconocerlo y el piloto lo habría enviado dos veces.
- **Los identificadores** de la campaña y de las dos subsecuencias están escritos
  al principio del script, y **van juntos**: una subsecuencia pertenece a su campaña
  madre (`parent_campaign`), así que al cambiar de campaña hay que cambiar los tres.
  Si algún día se crea otra subsecuencia, hay que añadirla ahí.
- **Historial de a qué campaña apunta:** de septiembre (`a2ddf4c5…`) se movió a la de
  diciembre (`16d3c207…`) el 8 de diciembre de 2026, cuando la primera quedó terminada.
