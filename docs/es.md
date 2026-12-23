# Rclone

[rclone](https://rclone.org/) copia y sincroniza archivos entre sus discos y
unos 70 almacenamientos en la nube (Google Drive, OneDrive, Dropbox, S3, un
NAS…). Esta integración conecta Gladys con el **control remoto** de rclone: un
dispositivo indica si hay una transferencia en curso, su velocidad, lo
transferido, los errores y la última tarea; cada remoto cuyo almacenamiento
indica su espacio se convierte en un dispositivo con su espacio usado, libre y
total. Las escenas pueden reaccionar cuando una tarea se completa o falla, una
escena o el panel puede iniciar una de las tres transferencias que usted
defina, y un widget lo resume todo.

Probada con un rclone 1.76 real (imagen Docker `rclone/rclone`, `rclone rcd`
con dos remotos locales y un remoto S3): copias y sincronizaciones iniciadas
desde una escena y desde el widget, una sincronización seguida mientras se
ejecuta, una tarea iniciada por otro cliente, una copia cuya carpeta no existe,
rclone reiniciado durante una tarea, una contraseña errónea y una dirección
donde nada responde. Desarrollada sin un Gladys real: sus comentarios son
bienvenidos en [las issues](https://github.com/guim31/gladys-rclone/issues).

## Lo que necesita

- Gladys Assistant 5.1.0 o posterior.
- Un rclone reciente (probado con la 1.76), iniciado con su control remoto y
  accesible desde la máquina de Gladys (puerto 5572 por defecto), por ejemplo:

  ```
  rclone rcd --rc-addr=0.0.0.0:5572 --rc-user=gladys --rc-pass=…
  ```

  `rclone rcd` sirve solo el control remoto. Cualquier otro comando de rclone
  también lo ofrece con `--rc` (un `rclone mount … --rc --rc-addr=…` por
  ejemplo): la integración muestra entonces las transferencias de ese comando.
  La imagen Docker `rclone/rclone` acepta las mismas opciones.

- Los remotos configurados en rclone (`rclone config`): la integración los
  usa, no los crea.

La integración lee rclone cada minuto por defecto (cada 10 segundos durante una
tarea), y el espacio de los remotos cada 30 minutos: el espacio consulta el
propio almacenamiento, una API en la nube en la mayoría de los casos, y cuenta
en sus cuotas.

## Primeros pasos

### 1. Iniciar el control remoto

Sin `--rc-user` ni `--rc-pass`, rclone rechaza la mayoría de los métodos; con
`--rc-no-auth`, cualquiera que llegue al puerto puede usar sus remotos: solo en
una red de confianza. El control remoto habla HTTP simple, salvo que se le dé
un certificado (`--rc-cert`, `--rc-key`).

### 2. Configurar la integración

En Gladys, **Integraciones → Rclone → Configuración**:

- **Dirección de rclone**: `http://192.168.1.2:5572` por ejemplo. Una dirección
  sola (`192.168.1.2`) significa `http://` en el puerto 5572.
- **Usuario** y **Contraseña**: el `--rc-user` y el `--rc-pass` de rclone.
  Vacíos con `--rc-no-auth`.
- **Intervalo de actualización**: 30 segundos, 1 minuto (por defecto) o
  5 minutos. rclone olvida una tarea terminada al cabo de un minuto: una tarea
  iniciada fuera de Gladys y más corta que el intervalo puede pasar
  desapercibida.
- **Idioma de los nombres**: idioma de los nombres de las funciones, de la
  última tarea y de los resultados de escena.

**Probar la conexión** lee rclone y resume: su versión, el número de remotos y
de tareas en curso.

### 3. Definir las transferencias

Hasta tres transferencias, cada una con:

- **nombre**: se muestra en el botón del widget y en las escenas
  («Transferencia 1» si está vacío);
- **modo**: _Copia_ (no elimina nada) o _Sincronización_ (deja el destino
  idéntico al origen, y por tanto elimina en el destino los archivos que el
  origen no tiene);
- **origen** y **destino**: como los toma rclone, `remoto:ruta`
  (`gdrive:Copia/fotos`) o una ruta en la máquina de rclone (`/srv/photos`).

Una sincronización solo se inicia si **Permitir sincronizar** está activado:
desactivado por defecto.

### 4. Añadir los dispositivos

En la pestaña **Descubrir**, añada el dispositivo «Rclone» y los remotos que
desee seguir. Los activadores de escena funcionan sin añadir nada.

## Los dispositivos

El dispositivo «Rclone»:

| Función                | Valor                                                      |
| ---------------------- | ---------------------------------------------------------- |
| Transferencia en curso | 1 mientras se transfiere un archivo o se ejecuta una tarea |
| Velocidad              | velocidad actual de las transferencias, en MB/s            |
| Transferido            | datos transferidos desde el inicio de rclone, en MB        |
| Errores                | errores desde el inicio de rclone                          |
| Tareas en curso        | copias y sincronizaciones en curso                         |
| Última tarea           | «Correcta · 23/12 15:03 · Photos», o «Fallida · … · …»     |

Cada remoto cuyo almacenamiento indica su espacio (Google Drive, OneDrive,
Dropbox, Box, pCloud, un disco local, SFTP con `df`… ni S3 ni Backblaze B2),
solo con los valores que da su almacenamiento:

| Función       | Valor |
| ------------- | ----- |
| Espacio usado | en GB |
| Espacio libre | en GB |
| Espacio total | en GB |

## Panel

El widget **Rclone** muestra las **Tareas en curso** y la **Velocidad**, la
**Última tarea** (en verde o en rojo), el espacio libre de cada remoto (en
naranja por debajo del 10 %), un botón por transferencia (una sincronización
solo si está permitida, y pide confirmación) y **Actualizar**. Sus ajustes ocultan los remotos o los
botones de transferencia.

## Escenas

### Activadores

- **Una tarea se completa**: una copia o sincronización termina sin errores.
  Información: transferencia (1, 2, 3, u `other` para una tarea iniciada en
  otro sitio), nombre, modo, origen, destino, duración en segundos, archivos
  transferidos, tamaño transferido.
- **Una tarea falla**: una copia o sincronización termina con un error, o se
  pierde porque rclone se reinició. Información: las seis primeras, el mensaje
  de error de rclone, el número de errores.

Cada activador puede limitarse a algunas transferencias, o a las tareas
iniciadas en otro sitio (vacío: todas).

Las tareas iniciadas fuera de Gladys (interfaz web de rclone, un script)
cuentan cuando una lectura las ve en curso; una tarea que termina sin
transferir, comprobar ni eliminar nada (un listado, por ejemplo) no se
anuncia.

### Acciones

- **Iniciar una transferencia**: inicia en segundo plano la transferencia 1, 2
  o 3 y da el número de tarea y el nombre. Su fin activa **Una tarea se
  completa** o **Una tarea falla**. Rechazada (en rojo) para una transferencia
  sin origen o sin destino, una sincronización mientras **Permitir
  sincronizar** está desactivado, o una transferencia ya en curso.

### Ideas de escenas

- Cada noche a las 2:00 → **Iniciar una transferencia** «Photos»; **Una tarea
  falla** → enviar un mensaje con el nombre y el mensaje de error.
- **Una tarea se completa** para la transferencia 2 → notificar con el tamaño
  transferido.
- Cuando no hay nadie en casa, iniciar la copia de seguridad de los
  documentos.

## Solución de problemas

- **«rclone no responde»**: compruebe la dirección y el puerto desde la
  máquina de Gladys, y que rclone escucha en la red (`--rc-addr=0.0.0.0:5572`,
  no `localhost:5572`).
- **«usuario o contraseña rechazados por rclone»**: vuelva a introducir el
  `--rc-user` y el `--rc-pass`.
- **«inicie rclone con --rc-user y --rc-pass (o --rc-no-auth)»**: rclone se
  ejecuta sin autenticación; añádalos a su comando.
- **Una tarea falla con «didn't find section in config file»**: el remoto del
  origen o del destino no existe en la configuración de rclone.
- **Falta un remoto en Descubrir**: su almacenamiento no indica su espacio
  (S3, B2…), o no se pudo leer: consulte los registros.
- **Una tarea iniciada en otro sitio no se anunció**: terminó entre dos
  lecturas; elija un intervalo de actualización más corto.
- Para ver más, ponga la variable `LOG_LEVEL` de la integración en `debug`.

## Límites

- Un rclone por integración, tres transferencias.
- La integración no configura rclone ni sus remotos, y no detiene ninguna
  tarea.
- Un rclone antiguo que no lista sus tareas en curso (`runningIds` de
  `job/list`) solo permite seguir las transferencias iniciadas por la
  integración.
- rclone guarda sus tareas y sus totales en memoria: vuelven a cero cuando se
  reinicia, y una tarea interrumpida entonces se anuncia como fallida.
- Sin relación con rclone. Informe de un problema o una idea en
  [las issues](https://github.com/guim31/gladys-rclone/issues).
