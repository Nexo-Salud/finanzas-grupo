-- =============================================
-- Préstamos recibidos por devolver (para el Flujo de caja)
-- Ejecuta esto UNA VEZ en: supabase.com → SQL Editor
-- No borra ni cambia movimientos.
-- =============================================

CREATE TABLE IF NOT EXISTS flujo_deudas (
  id              UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  empresa_id      UUID REFERENCES empresas(id) NOT NULL,
  acreedor        TEXT NOT NULL,            -- quién prestó la plata
  monto_original  NUMERIC NOT NULL,
  saldo           NUMERIC NOT NULL,         -- lo que falta devolver
  fecha_pago      DATE,                     -- vacío = sin fecha definida
  notas           TEXT,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE flujo_deudas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "auth_all_flujo_deudas" ON flujo_deudas;
CREATE POLICY "auth_all_flujo_deudas" ON flujo_deudas
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

NOTIFY pgrst, 'reload schema';

-- Tipo de préstamo: por_pagar (la empresa debe) o por_cobrar (le deben a la empresa)
ALTER TABLE flujo_deudas ADD COLUMN IF NOT EXISTS tipo TEXT DEFAULT 'por_pagar';
NOTIFY pgrst, 'reload schema';
