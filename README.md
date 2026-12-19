# Hybridge Blog API

Proyecto de Desarrollo Back-End para los checkpoints **3, 5 y 6**. Implementa Express, Sequelize, autores/publicaciones relacionados, migraciones versionadas, Passport Local y JWT. Los datos de prueba son sintéticos.

## Instalación y ejecución local

Requiere Node.js **22.13 o superior**; verificado con **24.16.0** y npm **11.13.0**.

```sh
npm ci
```

Copia `.env.example` como `.env` y establece un `JWT_SECRET` privado aleatorio de al menos 32 caracteres. Se puede generar con:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Con `DATABASE_URL` vacío, desarrollo usa SQLite persistente en `data/hybridge-blog.sqlite`. Esa carpeta no se versiona. Las pruebas usan archivos temporales independientes que se eliminan al terminar.

```sh
npm run db:migrate
npm start
```

`npm start` también aplica automáticamente las migraciones pendientes antes de escuchar. No usa `sync({ force: true })` ni borra tablas existentes. `npm run dev` reinicia con cambios mediante el modo watch de Node.

## PostgreSQL y despliegue

En producción establece `NODE_ENV=production`, `DATABASE_URL` de PostgreSQL y `JWT_SECRET` privado. El servidor usa el `PORT` del proveedor y escucha en `0.0.0.0`. Sin PostgreSQL o sin un secreto válido, no inicia.

Si la conexión requiere TLS, usa `DATABASE_SSL=true`: la verificación del certificado sigue habilitada. No se publican URLs privadas de base de datos ni tokens. `render.yaml` es una plantilla de servicios Free preparada para Render; no se desplegó en Render. Para ese arranque tradicional se usan `npm start` y el build `npm ci --omit=dev`. Umzug pertenece a las dependencias de producción; SQLite solo a las de desarrollo.

La verificación local más reciente tiene **26 comprobaciones aprobadas**. Además, el 18 de diciembre de 2026 se verificaron **17 comprobaciones sobre la URL HTTPS pública con PostgreSQL 18.7 de Neon**. La adaptación serverless está en `api/index.js`, `lib/serverless-handler.js` y `vercel.json`; `pg` se referencia explícitamente para que el empaquetador incluya el driver. Los resultados públicos históricos, sin credenciales ni tokens, están en [`docs/evidencias/cp8_http_publico.json`](docs/evidencias/cp8_http_publico.json).

La URL temporal fue https://rapid-sequoia-2afnr2j.tmp.now, con caducidad exacta **18 de diciembre de 2026 a las 07:41:04.768 de Cancún (12:41:04.768 UTC)**. La base Neon sin reclamar caduca el 21 de diciembre de 2026 a las 11:37:44.857 UTC; eso no extiende la vigencia de la URL. Las comprobaciones documentan el comportamiento durante su disponibilidad, no disponibilidad posterior. Véase [`README_DESPLIEGUE_TEMPORAL.md`](README_DESPLIEGUE_TEMPORAL.md) para la configuración, evidencia y límites.

## Modelos y migraciones

- `Author`: `id`, `name`, `createdAt`, `updatedAt`, `deletedAt`.
- `Post`: `id`, `title`, `content`, `authorId`, `createdAt`, `updatedAt`, `deletedAt`.
- `User`: `id`, `name`, `email` único, `password` con hash bcrypt, y los tres timestamps.

Las tablas se llaman `Authors`, `Posts` y `Users`, como las migraciones de Sequelize mostradas en la materia. `Author.hasMany(Post)` y `Post.belongsTo(Author)` utilizan una llave foránea no nula. Todos los modelos implementan borrado lógico con `paranoid: true`. No se elimina un autor mientras tenga publicaciones activas; se devuelve `409`.

`migrations/001-initial.js` contiene operaciones `up` y `down` transaccionales. Umzug aplica los cambios mediante Sequelize y registra sus nombres en `SequelizeMeta`, evitando repetir migraciones ya aplicadas.

## Rutas

| Método | Ruta | Acceso | Resultado normal |
|---|---|---|---|
| GET | `/`, `/health` | Público | 200; health comprueba la conexión DB |
| POST | `/api/signup` | Público | 201, sin contraseña ni hash en respuesta |
| POST | `/api/login` | Público | 200 con JWT Bearer válido una hora |
| GET | `/api/profile` | JWT | 200 con perfil del usuario |
| GET | `/api/authors`, `/api/authors/:id` | Público | 200 o 404 |
| POST | `/api/authors` | JWT | 201 |
| PATCH | `/api/authors/:id` | JWT | 200 |
| DELETE | `/api/authors/:id` | JWT | 204 vacío |
| GET | `/api/posts`, `/api/posts/:id` | Público | 200 o 404 |
| POST | `/api/posts` | JWT | 201 |
| PATCH | `/api/posts/:id` | JWT | 200; conserva campos no enviados |
| DELETE | `/api/posts/:id` | JWT | 204 vacío |
| DELETE | `/api/posts` con `{"id":1}` en body | JWT | **Contrato literal CP3: 204 vacío, 404 si no existe, 400 si falta o es inválido** |

Para las mutaciones, se envía `Authorization: Bearer <token>` obtenido del login. Los datos JSON se validan y solo se aceptan campos previstos. Los errores de validación devuelven `400`; un correo duplicado devuelve `409`. Los mensajes de error interno no exponen detalles de conexión.

Ejemplo de publicación: `{"title":"Mi publicación","content":"Contenido del blog","authorId":1}`. Un autor debe existir antes de asociarlo.

La materia exige **autenticación**, no un sistema editorial de roles: todos los usuarios registrados pueden modificar los autores y posts en este ejercicio. No equivale a autorización por propietario, roles administrativos ni un sistema completo de producción. Las lecturas devuelven como máximo 100 registros por colección.

## Evolución por checkpoint

- **CP3:** `examples/checkpoint3.js` conserva un ejemplo autónomo de la etapa inicial en memoria. Recibe `id` en el body y utiliza `res.status(204).end()`.
- **CP5:** `app.js` contiene el CRUD completo de publicaciones y autores, con persistencia de Sequelize.
- **CP6:** `auth/passport.js` configura las estrategias local/JWT; `app.js` añade `passport.authenticate('jwt', { session: false })` a las seis rutas mutantes y al DELETE adicional del CP3. Los JWT se verifican contra un usuario vigente en la DB.

## Validación real

```sh
npm test
```

La última ejecución guardada en `test-results.txt` tuvo **26 comprobaciones aprobadas, 0 fallidas**. Usa peticiones HTTP reales mediante `fetch` contra servidores Express escuchando en puertos locales efímeros. Comprueba CRUD, 401 en los seis endpoints mutantes, validación, 404, 204 con cuerpo vacío, bcrypt, JWT inválido/expirado, llave foránea, borrado lógico, migraciones idempotentes y lectura persistente desde una segunda conexión al archivo SQLite. No contiene tokens ni credenciales de usuario reales.

El adaptador serverless reutiliza una inicialización válida y comparte la inicialización en curso entre peticiones. Si el arranque falla, intenta cerrar su pool y descarta la promesa rechazada para permitir que una petición posterior vuelva a iniciar la aplicación. Las pruebas HTTP reproducen un primer fallo con respuesta 503 seguido de recuperación 200, verifican el cierre del pool fallido y la reutilización del arranque correcto. Un error al cerrar el pool tampoco impide el reintento.

La instalación reportó alertas moderadas transitivas de Sequelize/Umzug: `audit-production.json` conserva el informe de npm (**7 moderadas, 0 altas y 0 críticas** en producción). No se forzó una versión incompatible de Sequelize. Se fijó `tar@8.0.2` para el árbol de SQLite de desarrollo, eliminando la alerta alta de esa dependencia. Este estado no equivale a una auditoría de seguridad completa.

## Referencias

Las consignas fueron consultadas en las lecciones de Hybridge de APIs RESTful, Bases de datos y ORMs, CRUDs y Autenticación. Para la implementación se verificaron las APIs de [asociaciones de Sequelize 6](https://sequelize.org/docs/v6/core-concepts/assocs/), [Passport Local](https://www.passportjs.org/packages/passport-local/) y [Passport JWT](https://www.passportjs.org/packages/passport-jwt/).
