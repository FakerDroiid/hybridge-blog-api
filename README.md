# Hybridge Blog API

Proyecto de Desarrollo Back-End para los checkpoints **3, 5, 6 y 8**. Implementa Express, Sequelize, autores/publicaciones relacionados, migraciones versionadas, Passport Local y JWT. Los datos de prueba son sintéticos.

## API pública

**URL de producción:** [hybridge-blog-api-fackkerdroiid.vercel.app](https://hybridge-blog-api-fackkerdroiid.vercel.app).

Enlaces de lectura que funcionan sin iniciar sesión:

- [Estado de la API y su conexión a PostgreSQL](https://hybridge-blog-api-fackkerdroiid.vercel.app/health): devuelve `200` y `{"status":"ok"}`.
- [Publicación sintética de demostración](https://hybridge-blog-api-fackkerdroiid.vercel.app/api/posts/2).
- [Autor sintético de demostración](https://hybridge-blog-api-fackkerdroiid.vercel.app/api/authors/2).
- [Lista de publicaciones](https://hybridge-blog-api-fackkerdroiid.vercel.app/api/posts).

La API está en un proyecto normal de **Vercel Hobby** y la base PostgreSQL está guardada en una cuenta **Neon Free**. No tienen la caducidad programada de un recurso temporal. La disponibilidad depende de mantener las cuentas y de las cuotas y condiciones de los proveedores. [Planes de Vercel Hobby](https://vercel.com/docs/plans/hobby), [Neon Free](https://neon.com/pricing).

El alias de producción está asignado al despliegue activo y lo mantiene dentro de las excepciones de retención de Vercel. Tras inactividad puede haber una pequeña demora en la primera petición mientras se activa el cómputo de la base. [Retención del alias de producción](https://vercel.com/docs/deployment-retention), [reactivación de Neon](https://neon.com/docs/introduction/scale-to-zero).

El **19 de diciembre de 2026** se verificaron **34 comprobaciones HTTP públicas, todas aprobadas**. También se crearon el autor y la publicación de demostración, se realizó otro despliegue del mismo código y se comprobó que conservaban sus IDs y los campos de contenido examinados en PostgreSQL. Las evidencias sin credenciales están en [`docs/evidencias/evidencia-http-permanente.json`](docs/evidencias/evidencia-http-permanente.json), [`persistencia-demo-permanente.json`](docs/evidencias/persistencia-demo-permanente.json) y [`despliegue-permanente-verificado.json`](docs/evidencias/despliegue-permanente-verificado.json).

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

Si la conexión requiere TLS, usa `DATABASE_SSL=true`: la verificación del certificado sigue habilitada. La conexión activa a Neon usa TLS con verificación del certificado. Las variables de producción se configuran privadamente en Vercel; no se publican URLs privadas de base de datos ni tokens.

El código desplegado y verificado corresponde al commit [`827fd5a`](https://github.com/FakerDroiid/hybridge-blog-api/commit/827fd5adabf841fa6db12c45c8f71ec63ef1ea2f). La adaptación serverless está en `api/index.js`, `lib/serverless-handler.js` y `vercel.json`; `pg` se referencia explícitamente para que el empaquetador incluya el driver. Umzug pertenece a las dependencias de producción; SQLite solo a las de desarrollo.

`index.js` conserva el arranque tradicional mediante `npm start`; las migraciones también se pueden aplicar con `npm run db:migrate`. La plantilla `render.yaml` se conserva como material del ejercicio y no corresponde al servicio activo.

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

La última ejecución local guardada en `test-results.txt` tuvo **27 comprobaciones aprobadas, 0 fallidas**. Usa peticiones HTTP reales mediante `fetch` contra servidores Express escuchando en puertos locales efímeros. Comprueba CRUD, 401 en los seis endpoints mutantes, validación, 404, 204 con cuerpo vacío, bcrypt, JWT inválido/expirado, llave foránea, borrado lógico, migraciones idempotentes y lectura persistente desde una segunda conexión al archivo SQLite. No contiene tokens ni credenciales de usuario reales.

El adaptador serverless reutiliza una inicialización válida y comparte la inicialización en curso entre peticiones. Si el arranque falla, intenta cerrar su pool y descarta la promesa rechazada para permitir que una petición posterior vuelva a iniciar la aplicación. Las pruebas HTTP reproducen un primer fallo con respuesta 503 seguido de recuperación 200, verifican el cierre del pool fallido y la reutilización del arranque correcto. Un error al cerrar el pool tampoco impide el reintento.

Otra prueba HTTP verifica que el diagnóstico interno conserva códigos de conexión útiles y descarta mensajes libres, URLs, contraseñas y JWT, sin enviar las causas internas en la respuesta pública.

La instalación reportó alertas moderadas transitivas de Sequelize/Umzug: `audit-production.json` conserva el informe de npm (**7 moderadas, 0 altas y 0 críticas** en producción). No se forzó una versión incompatible de Sequelize. Se fijó `tar@8.0.2` para el árbol de SQLite de desarrollo, eliminando la alerta alta de esa dependencia. Este estado no equivale a una auditoría de seguridad completa.

## Referencias

Las consignas fueron consultadas en las lecciones de Hybridge de APIs RESTful, Bases de datos y ORMs, CRUDs y Autenticación. Para la implementación se verificaron las APIs de [asociaciones de Sequelize 6](https://sequelize.org/docs/v6/core-concepts/assocs/), [Passport Local](https://www.passportjs.org/packages/passport-local/) y [Passport JWT](https://www.passportjs.org/packages/passport-jwt/).

## Registro histórico

La primera entrega temporal y sus comprobaciones se conservan en [`README_DESPLIEGUE_TEMPORAL.md`](README_DESPLIEGUE_TEMPORAL.md). La URL vigente de revisión es la de producción indicada al inicio de este documento.
