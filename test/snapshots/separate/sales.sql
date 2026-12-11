CREATE DATABASE reference_db
	TEMPLATE template0
	ENCODING UTF8
	LC_COLLATE 'C'
	LC_CTYPE 'C'
	TABLESPACE 'pg_default';

CREATE SCHEMA sales;
SET search_path TO sales, public;

/*
CREATE TYPE sales.status_kind AS ENUM ('draft', 'active', 'retired');

COMMENT ON TYPE sales.status_kind IS 'Lifecycle state of a record';
 */

/*
CREATE TYPE sales.postal_address AS (
	street varchar(100),
	city text COLLATE "C",
	zip char(5),
	-- geo_point point
);

COMMENT ON TYPE sales.postal_address IS 'Composite type for an address';
 */

/*
CREATE TYPE sales.price_band AS RANGE (
	SUBTYPE=numeric,
	SUBTYPE_OPCLASS=numeric_ops,
	MULTIRANGE_TYPE_NAME=price_band_multi
);

COMMENT ON TYPE sales.price_band IS 'Range of prices';
 */

CREATE TYPE sales.label_range AS RANGE (
	SUBTYPE=text,
	COLLATION=C
);

/*
CREATE DOMAIN sales.positive_amount AS numeric(12,2)
	CONSTRAINT positive_amount_check CHECK (VALUE >= 0);

COMMENT ON DOMAIN sales.positive_amount IS 'Domain with NOT NULL, default and check';
 */

/*
CREATE DOMAIN sales.short_code AS varchar(10)
	COLLATE C
	CHECK (VALUE ~ '^[A-Z]+$');

 */

/*
CREATE TYPE sales.unused_kind AS ENUM ('a', 'b');

 */

CREATE TABLE sales.event_log (
	event_id bigint,
	occurred_on date,
	customer_region char(2),
	customer_no integer,
	kind varchar(20)
) PARTITION BY RANGE (occurred_on);

CREATE TABLE sales.event_log_2026
 PARTITION OF sales.event_log  
 FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');

CREATE TABLE sales.region_stat (
	region_code char(2),
	total numeric(14,2)
) PARTITION BY LIST (lower(region_code));

CREATE TABLE sales.hash_bucket (
	bucket_key integer
) PARTITION BY HASH (bucket_key);

CREATE TABLE sales.hash_bucket_0
 PARTITION OF sales.hash_bucket  
 FOR VALUES WITH (MODULUS 2, REMAINDER 0);

CREATE TABLE sales.order_line (
	line_id bigserial,
	product_id integer,
	customer_region char(2),
	customer_no integer,
	email varchar(255),
	tenant varchar(20),
	parent_line_id bigint,
	quantity integer,
	band label_range
);

CREATE OR REPLACE VIEW sales.v_customer_orders
	WITH (check_option=local,security_barrier,security_invoker)
AS SELECT core.customer.display_name,
		core.customer.email as contact_email,
		sales.order_line.quantity
	FROM core.customer, sales.order_line
	WITH CASCADED CHECK OPTION;

CREATE MATERIALIZED VIEW IF NOT EXISTS sales.mv_customer_totals USING heap
WITH (
	fillfactor=100,
	parallel_workers=1,
	autovacuum_enabled=true,
	autovacuum_vacuum_threshold=100,
	toast.autovacuum_enabled=true,
	toast_tuple_target=4096
)
TABLESPACE pg_default
AS SELECT customer_no, sum(quantity) AS total FROM sales.order_line GROUP BY customer_no
WITH DATA;

ALTER TABLE IF EXISTS sales.event_log ALTER COLUMN event_id SET NOT NULL;

ALTER TABLE IF EXISTS sales.event_log ALTER COLUMN occurred_on SET NOT NULL;

ALTER TABLE IF EXISTS sales.order_line ALTER COLUMN product_id SET NOT NULL;

ALTER TABLE IF EXISTS sales.order_line ALTER COLUMN quantity SET DEFAULT 1;

ALTER TABLE IF EXISTS sales.order_line ADD CONSTRAINT chk_order_line_quantity CHECK (quantity > 0);

ALTER TABLE IF EXISTS sales.event_log ADD CONSTRAINT pk_event_log PRIMARY KEY (event_id, occurred_on);

ALTER TABLE IF EXISTS sales.order_line ADD CONSTRAINT order_line_pkey PRIMARY KEY (line_id);

COMMENT ON VIEW sales.v_customer_orders IS 'View built from columns, no SELECT statement';

ALTER TABLE IF EXISTS sales.order_line ADD CONSTRAINT fk_order_line_product FOREIGN KEY (product_id) REFERENCES core.product(product_id) MATCH SIMPLE ON DELETE CASCADE ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE IF EXISTS sales.order_line ADD CONSTRAINT fk_order_line_customer FOREIGN KEY (customer_region, customer_no) REFERENCES core.customer(region_code, customer_no) MATCH FULL ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE IF EXISTS sales.order_line ADD CONSTRAINT fk_order_line_customer_uk FOREIGN KEY (email, tenant) REFERENCES core.customer(email, tenant) ON DELETE RESTRICT;

ALTER TABLE IF EXISTS sales.event_log ADD CONSTRAINT fk_event_customer FOREIGN KEY (customer_region, customer_no) REFERENCES core.customer(region_code, customer_no);

-- ALTER TABLE IF EXISTS sales.order_line ADD CONSTRAINT fk_deactivated FOREIGN KEY (product_id) REFERENCES core.product(product_id);

CREATE INDEX ix_event_kind_only
 ON ONLY sales.event_log USING BTREE (kind) ;

CREATE INDEX ix_event_kind
 ON sales.event_log USING BTREE (customer_no) ;

CREATE INDEX ix_order_line_product
 ON sales.order_line USING BTREE (product_id) ;
