# DYNEXA — texto del envío (español)

**Nombre:** DYNEXA

**Lema:** Dinero de empresa que se aprueba, no solo se envía: empresas verificadas, aprobación de dos personas y reglas de control, con el token DXA en Uniswap v4.

**Continuidad:** continúa "DYNEXA: Real People, Real Loyalty" de ETHOnline 2026.

## Qué es

DYNEXA nació como una app de lealtad para pequeños negocios en Bolivia: el cliente prueba su compra con una foto, un agente la revisa y se paga la recompensa. Esta semana la convertimos en algo en lo que una empresa puede confiar su dinero.

## Qué hay de nuevo esta semana

- **Auditamos nuestra propia app y corregimos lo que encontramos.** Nueve formas de mover dinero sin permiso (por ejemplo un cobro negativo en el POS, o una misma foto premiada muchas veces) y hallazgos posteriores. Cada uno tiene su prueba; pasan 46 tests de la API.
- **Inicio de sesión real y cuentas de empresa.** El servidor verifica el token de Privy en cada llamada privada. Hay roles, las empresas están separadas entre sí y un administrador de DYNEXA debe verificarlas antes de que gasten. El registro de auditoría no se puede editar.
- **Proveedores, facturas y solicitudes de pago.** La wallet de un proveedor la aprueba una segunda persona; si cambia, se cancelan los pagos abiertos. De la factura se guarda solo la huella SHA-256. Un pago lo decide un conjunto fijo de reglas, no un modelo. **El prototipo llega hasta "aprobado": no envía el dinero.**
- **Token DXA y un pool de Uniswap v4 en Ethereum Sepolia.** Desplegamos DXA con un stablecoin de prueba sin valor, abrimos el pool y ejecutamos un swap con mínimo garantizado: 5,000 DXA a 474.602106 tUSD, igual a la cotización en cadena. Después hicimos un swap de 500 DXA por la Trading API sobre el mismo pool: 44.969405 tUSD, igual a su cotización.

## Límites

Solo tokens de prueba. No intentamos Bloxchain, ENS ni Hedera. La Trading API de Uniswap se usó desde un script, no desde la app. Quedan riesgos abiertos documentados en el repositorio.

## Enlaces

Repositorio: https://github.com/themaurixbo/dynexa-real-people-real-loyalty · App: https://realloyalty.dynexa.us · Video: <agregar enlace>
