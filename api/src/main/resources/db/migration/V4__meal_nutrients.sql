ALTER TABLE meals
    DROP CONSTRAINT meals_source_check,
    ADD CONSTRAINT meals_source_check CHECK (source IN ('manual', 'barcode', 'ai', 'catalog')),
    ADD COLUMN unit VARCHAR(2) NOT NULL DEFAULT 'g' CHECK (unit IN ('g', 'ml')),
    ADD COLUMN protein DOUBLE PRECISION CHECK (protein BETWEEN 0 AND 10000),
    ADD COLUMN carbs DOUBLE PRECISION CHECK (carbs BETWEEN 0 AND 10000),
    ADD COLUMN fat DOUBLE PRECISION CHECK (fat BETWEEN 0 AND 10000),
    ADD COLUMN sugars DOUBLE PRECISION CHECK (sugars BETWEEN 0 AND 10000),
    ADD COLUMN fiber DOUBLE PRECISION CHECK (fiber BETWEEN 0 AND 10000),
    ADD COLUMN saturated_fat DOUBLE PRECISION CHECK (saturated_fat BETWEEN 0 AND 10000),
    ADD COLUMN barcode VARCHAR(14) CHECK (barcode ~ '^([0-9]{8}|[0-9]{12,14})$');
