-- =============================================
-- MÓDULO NUEVO: Flujo de caja
-- Ejecuta esto UNA VEZ en: supabase.com → SQL Editor
-- No borra datos. El paso 3 solo renombra algunas categorías de movimientos.
-- =============================================

-- 1) Saldos del banco (se guardan solos al importar la cartola)
CREATE TABLE IF NOT EXISTS saldos_banco (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  empresa_id  UUID REFERENCES empresas(id) NOT NULL,
  fecha       DATE NOT NULL,
  saldo       NUMERIC NOT NULL,
  fuente      TEXT DEFAULT 'cartola',      -- cartola | manual | conexion
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (empresa_id, fecha)
);

-- 2) Gastos fijos que se repiten cada mes (arriendo, sueldos, Previred, SII, etc.)
CREATE TABLE IF NOT EXISTS flujo_gastos_fijos (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  empresa_id  UUID REFERENCES empresas(id) NOT NULL,
  descripcion TEXT NOT NULL,
  categoria   TEXT,
  monto       NUMERIC NOT NULL,
  dia_mes     INTEGER NOT NULL CHECK (dia_mes BETWEEN 1 AND 31),
  activo      BOOLEAN DEFAULT true,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE saldos_banco       ENABLE ROW LEVEL SECURITY;
ALTER TABLE flujo_gastos_fijos ENABLE ROW LEVEL SECURITY;

-- Igual que el resto del sistema: usuarios autenticados leen/escriben
-- (el filtro por empresa lo hace la plataforma).
DROP POLICY IF EXISTS "auth_all_saldos_banco" ON saldos_banco;
CREATE POLICY "auth_all_saldos_banco" ON saldos_banco
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "auth_all_flujo_gastos_fijos" ON flujo_gastos_fijos;
CREATE POLICY "auth_all_flujo_gastos_fijos" ON flujo_gastos_fijos
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- 3) Unificar los nombres de categorías de los archivos de septiembre y octubre
--    con los nombres que usa la plataforma (para que los reportes los sumen juntos).
UPDATE movimientos SET categoria = 'Arriendos pagados'       WHERE categoria = 'Arriendo';
UPDATE movimientos SET categoria = 'Boletas de honorarios'   WHERE categoria = 'Honorarios';
UPDATE movimientos SET categoria = 'Controlfarma software'   WHERE categoria = 'Software';
UPDATE movimientos SET categoria = 'Gastos generales'        WHERE categoria = 'Otros egresos';
UPDATE movimientos SET categoria = 'Transferencias recibidas' WHERE categoria = 'Ventas transferencia';

NOTIFY pgrst, 'reload schema';
