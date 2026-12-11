-- =============================================
-- Categorías aprendidas al importar la cartola del banco
-- Ejecuta esto UNA VEZ en: supabase.com → SQL Editor
-- No borra ni cambia movimientos.
-- =============================================

CREATE TABLE IF NOT EXISTS reglas_categoria (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  empresa_id  UUID REFERENCES empresas(id) NOT NULL,
  patron      TEXT NOT NULL,        -- nombre de la contraparte, ej: "MARIA HENRIQUEZ"
  tipo        TEXT NOT NULL,        -- ingreso | gasto
  categoria   TEXT NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (empresa_id, patron, tipo)
);

ALTER TABLE reglas_categoria ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "auth_all_reglas_categoria" ON reglas_categoria;
CREATE POLICY "auth_all_reglas_categoria" ON reglas_categoria
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- Punto de partida para Farmacias del Sol, según cómo se categorizó en septiembre y octubre
INSERT INTO reglas_categoria (empresa_id, patron, tipo, categoria)
SELECT e.id, r.patron, 'gasto', r.categoria
FROM empresas e
CROSS JOIN (VALUES
  ('SEBASTIAN ENRIQUE',   'Remuneraciones'),
  ('SEBASTIAN INOSTROZA', 'Remuneraciones'),
  ('TONG SILVA',          'Boletas de honorarios'),
  ('MARIA HENRIQUEZ',     'Boletas de honorarios'),
  ('JAQUELINE QUINTANA',  'Boletas de honorarios'),
  ('FAJARDO AVENDANO',    'Boletas de honorarios'),
  ('YULIANNA INFANTA',    'Boletas de honorarios'),
  ('KIMBERLY ISAZKU',     'Boletas de honorarios')
) AS r(patron, categoria)
WHERE e.nombre_corto ILIKE 'FARMACIAS DEL SOL%'
ON CONFLICT (empresa_id, patron, tipo) DO NOTHING;

NOTIFY pgrst, 'reload schema';
