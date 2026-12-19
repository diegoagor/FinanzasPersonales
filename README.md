# Ahorro en pareja

App web instalable (PWA) para llevar el ahorro de un hogar: aportes y retiros por mes, metas periódicas (diarias, mensuales, trimestrales, bonos anuales…), cartera de acciones valuada al cierre de cada mes y un gráfico del ahorro total con pronóstico a 6 meses.

- **Datos:** Supabase (Postgres + login por email). Cada hogar ve solo sus datos (Row Level Security).
- **Compartir:** una persona crea el hogar y comparte el código de invitación; la otra se registra y se une con ese código. Los cambios se sincronizan en vivo.
- **Cotizaciones:** Twelve Data, con la clave gratuita de cada hogar (el plan gratis es de uso personal: acciones y ETFs de EE. UU. y tipos de cambio, 800 consultas por día). Cualquier precio se puede cargar a mano.
- **Sin build:** HTML, CSS y JS planos. Se publica tal cual con GitHub Pages.

## Puesta en marcha

### 1. Supabase
1. Crear un proyecto en [supabase.com](https://supabase.com) (plan gratis).
2. **SQL Editor → New query**: pegar todo `supabase/schema.sql` y ejecutar (**Run**). Se puede volver a ejecutar sin romper nada.
3. **Authentication → URL Configuration**:
   - *Site URL*: `https://diegoagor.github.io/FinanzasPersonales/`
   - *Redirect URLs*: agregar la misma dirección.
4. **Authentication → Providers → Email**: dejarlo activado. Si "Confirm email" está activo, cada persona tiene que confirmar su email antes de entrar (recomendado).
5. **Project Settings → API**: copiar el *Project URL* y la *anon / publishable key* en `config.js`.

> La anon key es pública por diseño. **Nunca** pongas la `service_role` key ni la contraseña de la base de datos en este repo.

### 2. GitHub Pages
**Settings → Pages → Build and deployment**: *Deploy from a branch*, rama `main`, carpeta `/ (root)`. En uno o dos minutos queda en `https://diegoagor.github.io/FinanzasPersonales/`.

### 3. Usarla
1. Abrir la dirección, **Crear cuenta** y luego **Crear hogar**.
2. En **Hogar y cuenta**, copiar el código de invitación y pasárselo a la otra persona, que crea su cuenta y elige **Unirme**.
3. (Opcional) Pegar la clave gratuita de [Twelve Data](https://twelvedata.com/) para que **Actualizar cotizaciones** traiga los precios.
4. En el celular: abrir la dirección y **Agregar a pantalla de inicio** (Safari: botón Compartir; Chrome Android: menú ⋮ → Instalar app).

### Migrar los datos desde la versión en Claude
En **Hogar y cuenta → Importar copia**, elegir el archivo `ahorro-datos-actuales.json`. Conviene hacerlo con el hogar recién creado, porque importar dos veces duplica los movimientos.

## Archivos
| Archivo | Qué es |
|---|---|
| `index.html`, `style.css`, `app.js` | La app |
| `config.js` | URL y clave pública de Supabase |
| `supabase/schema.sql` | Tablas, reglas de acceso, invitaciones y sincronización en vivo |
| `manifest.webmanifest`, `sw.js`, `icons/` | Lo que la hace instalable y que abra sin conexión |

## Cómo calcula
- **Efectivo** = ahorro inicial + aportes − retiros − lo pasado a inversiones.
- **Acciones**: para cada mes, las acciones compradas hasta ese mes × cierre de ese mes × tipo de cambio de ese mes. Si falta un mes, se usa la cotización más cercana.
- **Metas**: cada aporte periódico se reparte en los meses que le tocan (diaria = monto × días del mes; semanal = monto × días ÷ 7; trimestral, semestral y anual, el mes elegido).
- **Pronóstico**: desde hoy, suma cada mes el 100%, el 75% o el 50% de lo que piden las metas; las acciones quedan a su valor de hoy.
