# CP8 · API publicada temporalmente en Vercel

Se desplegó la API Express con Sequelize, Passport y una base PostgreSQL real de Neon, mediante los flujos oficiales de Vercel Temporary Deployments y Claimable Neon. No se creó cuenta, agregó tarjeta ni reutilizó infraestructura comercial.

**URL pública:** https://rapid-sequoia-2afnr2j.tmp.now

**Caducidad exacta del proyecto Vercel:** 18 de diciembre de 2026, 07:41:04.768 de Cancún (12:41:04.768 UTC).

La fecha proviene de `deployment.expiresAt` devuelto por la CLI, no de una estimación. Es un despliegue real con destino `production`, pero temporal. Después de esa fecha la URL deja de ser una entrega consultable, salvo que el propietario reclame el proyecto antes de su caducidad.

**Caducidad de la base Neon sin reclamar:** 21 de diciembre de 2026, 06:37:44.857 de Cancún (11:37:44.857 UTC). La base no amplía la vigencia de Vercel: actualmente el límite efectivo es el 18 de diciembre a las 07:41.

## Adaptación del repositorio

- `api/index.js` exporta el manejador Express para la función serverless y conserva las rutas, validaciones y Passport de `app.js`.
- `vercel.json` dirige las peticiones al manejador Node de `api/index.js`.
- `models/index.js` referencia explícitamente `pg` mediante `dialectModule`; así el trazador de dependencias lo incluye en el paquete serverless. Sin esa referencia, el primer paquete omitía el driver y devolvía 503.
- `.vercelignore` excluye datos locales, pruebas, dependencias y archivos de entorno del conjunto de fuentes.
- Se mantienen `index.js` y `render.yaml` para el arranque tradicional en Render.

Las variables necesarias son `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV=production` y `DATABASE_SSL=true` para Neon. El enlace PostgreSQL se probó con `sslmode=verify-full`; la comprobación del certificado no se desactivó. Los valores se configuraron como entorno privado de función usando el Build Output API, sin escribirlos en el código del repositorio.

**No versionar ni publicar `.vercel/output`, archivos `.env`, controles de reclamación o credenciales.** Los controles para reclamar los recursos permanecen fuera del repositorio, en almacenamiento local privado.

## Comprobación real

La URL pública superó 17 comprobaciones HTTP/DB sobre PostgreSQL 18.7:

- `GET /` y `GET /health`: 200.
- Migraciones aplicadas e idempotentes.
- Registro e inicio de sesión con Passport Local.
- Perfil con JWT válido: 200; JWT inválido o petición protegida sin autenticación: 401.
- Creación, lectura, actualización y borrado de publicaciones, incluyendo el contrato de CP3 con `id` en el body de DELETE.
- Eliminación de los registros de prueba y comprobación de 404 tras borrar una publicación.

La evidencia JSON contiene fechas, rutas y estados HTTP, sin contraseñas ni tokens. Estas pruebas validan el comportamiento observado durante la vigencia del despliegue; no garantizan disponibilidad después de su caducidad.

## Conservar la entrega

Para una URL estable de revisión académica, el propietario deberá conservar los proyectos en sus propias cuentas o usar el manifiesto gratuito de Render. Reclamar Neon rota las credenciales anteriores: después hay que actualizar `DATABASE_URL` del despliegue. No se realizó una reclamación automática ni se aceptaron suscripciones de pago.

Fuentes oficiales:

- [Vercel: despliegue sin iniciar sesión](https://vercel.com/docs/deployments/deploy-without-logging-in).
- [Vercel: configuración privada de funciones](https://vercel.com/docs/build-output-api/primitives#serverless-function-configuration).
- [Neon: proyectos sin cuenta](https://neon.com/claimable-neon).
