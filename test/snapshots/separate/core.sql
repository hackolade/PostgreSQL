CREATE DATABASE reference_db
	TEMPLATE template0
	ENCODING UTF8
	LC_COLLATE 'C'
	LC_CTYPE 'C'
	TABLESPACE 'pg_default';

CREATE SCHEMA IF NOT EXISTS core;
SET search_path TO core, public;

CREATE OR REPLACE FUNCTION core.set_updated_at
	()
	RETURNS trigger
	LANGUAGE plpgsql
	VOLATILE
	NOT LEAKPROOF
AS $BODY$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$BODY$;

COMMENT ON FUNCTION core.set_updated_at IS 'Trigger function';

CREATE OR REPLACE FUNCTION core.log_change
	()
	RETURNS trigger
	LANGUAGE plpgsql
	NOT LEAKPROOF
AS $BODY$
BEGIN
  RETURN NULL;
END;
$BODY$;

CREATE OR REPLACE FUNCTION core.price_with_tax
	(IN amount numeric, IN rate numeric DEFAULT 0.21, OUT total numeric)
	RETURNS 
	LANGUAGE sql
	IMMUTABLE
	LEAKPROOF
	RETURNS NULL ON NULL INPUT
	SECURITY DEFINER
	PARALLEL SAFE
	COST 5
	SET SET search_path = core
AS $BODY$
SELECT amount * (1 + rate)
$BODY$;

COMMENT ON FUNCTION core.price_with_tax IS 'All function options';

CREATE FUNCTION core.list_numbers
	(VARIADIC nums integer[], INOUT label text)
	RETURNS SETOF record
	LANGUAGE sql
	STABLE
	NOT LEAKPROOF
	STRICT
	SECURITY INVOKER
	PARALLEL RESTICTED
	ROWS 50
AS $BODY$
SELECT unnest(nums), label
$BODY$;

CREATE OR REPLACE PROCEDURE core.archive_customers (IN before_date date, INOUT moved integer DEFAULT 0)
	LANGUAGE plpgsql
AS $BODY$
BEGIN
  moved := 0;
END;
$BODY$;

CREATE PROCEDURE core.noop ()
	LANGUAGE sql
AS $BODY$
SELECT 1
$BODY$;

CREATE TYPE core.status_kind AS ENUM ('draft', 'active', 'retired');

COMMENT ON TYPE core.status_kind IS 'Lifecycle state of a record';

CREATE TYPE core.postal_address AS (
	street varchar(100),
	city text COLLATE "C",
	zip char(5),
	-- geo_point point
);

COMMENT ON TYPE core.postal_address IS 'Composite type for an address';

CREATE TYPE core.price_band AS RANGE (
	SUBTYPE=numeric,
	SUBTYPE_OPCLASS=numeric_ops,
	MULTIRANGE_TYPE_NAME=price_band_multi
);

COMMENT ON TYPE core.price_band IS 'Range of prices';

/*
CREATE TYPE core.label_range AS RANGE (
	SUBTYPE=text,
	COLLATION=C
);

 */

CREATE DOMAIN core.positive_amount AS numeric(12,2)
	CONSTRAINT positive_amount_check CHECK (VALUE >= 0);

COMMENT ON DOMAIN core.positive_amount IS 'Domain with NOT NULL, default and check';

CREATE DOMAIN core.short_code AS varchar(10)
	COLLATE C
	CHECK (VALUE ~ '^[A-Z]+$');

/*
CREATE TYPE core.unused_kind AS ENUM ('a', 'b');

 */

CREATE SEQUENCE IF NOT EXISTS core.seq_full
	AS bigint
	INCREMENT BY 5
	START WITH 100
	MINVALUE 1
	MAXVALUE 1000000
	CACHE 10
	CYCLE;

CREATE SEQUENCE core.seq_owned_none
	AS integer
	OWNED BY NONE;

CREATE UNLOGGED SEQUENCE core.seq_unlogged
	AS smallint;

CREATE TEMPORARY SEQUENCE seq_temporary;

CREATE TABLE IF NOT EXISTS core.type_catalog (
	id bigserial,
	c_char char(10),
	c_varchar varchar(50) COLLATE "C",
	c_text text,
	c_bit bit(8),
	c_varbit varbit(16),
	c_tsvector tsvector,
	c_tsquery tsquery,
	c_text_array text[3],
	c_int_matrix integer[][],
	c_smallint smallint,
	c_integer integer,
	c_bigint bigint,
	c_numeric numeric(10,2),
	c_numeric_p numeric(8),
	c_real real,
	c_double double precision,
	c_smallserial smallserial,
	c_serial serial,
	c_money money,
	c_bytea bytea,
	c_date date,
	c_time time(3) WITH TIME ZONE,
	c_timestamp timestamp(6) WITHOUT TIME ZONE,
	c_timestamptz timestamp WITH TIME ZONE,
	c_interval interval,
	c_boolean boolean,
	c_int4range int4range,
	c_int8range int8range,
	c_numrange numrange,
	c_daterange daterange,
	c_tsrange tsrange,
	c_tstzrange tstzrange,
	c_int4multirange int4multirange,
	c_int8multirange int8multirange,
	c_nummultirange nummultirange,
	c_datemultirange datemultirange,
	c_tsmultirange tsmultirange,
	c_tstzmultirange tstzmultirange,
	c_point point,
	c_line line,
	c_lseg lseg,
	c_box box,
	c_path path,
	c_polygon polygon,
	c_circle circle,
	c_inet inet,
	c_cidr cidr,
	c_macaddr macaddr,
	c_macaddr8 macaddr8,
	c_uuid uuid,
	c_oid oid,
	c_regclass regclass,
	c_regcollation regcollation,
	c_regconfig regconfig,
	c_regdictionary regdictionary,
	c_regnamespace regnamespace,
	c_regoper regoper,
	c_regoperator regoperator,
	c_regproc regproc,
	c_regprocedure regprocedure,
	c_regrole regrole,
	c_regtype regtype,
	c_json json,
	c_jsonb jsonb,
	c_xml xml,
	c_status status_kind,
	c_address postal_address,
	c_price_band price_band,
	c_amount positive_amount,
	c_code short_code,
	c_generated numeric(12,2) GENERATED ALWAYS AS (c_numeric * 2) STORED,
	c_required_comment varchar(20),
	c_checked integer,
	c_unique_inline varchar(30),
	c_unique_named varchar(30),
	c_alternate varchar(30) --,
	-- c_deactivated_last text
);


COMMENT ON COLUMN core.type_catalog.c_status IS 'Lifecycle state of a record';

COMMENT ON COLUMN core.type_catalog.c_address IS 'Composite type for an address';

COMMENT ON COLUMN core.type_catalog.c_price_band IS 'Range of prices';

COMMENT ON COLUMN core.type_catalog.c_amount IS 'Domain with NOT NULL, default and check';

CREATE UNLOGGED TABLE IF NOT EXISTS core.customer (
	region_code char(2),
	customer_no integer,
	email varchar(255),
	tenant varchar(20),
	display_name varchar(100),
	credit_limit numeric(12,2),
	valid_period daterange,
	profile jsonb,
	created_at timestamp WITH TIME ZONE,
	updated_at timestamp WITH TIME ZONE,
	search_text tsvector,
	status varchar(10) --,
	-- legacy_flag boolean
) USING heap
WITH (
	fillfactor=90,
	parallel_workers=2,
	autovacuum_enabled=true,
	vacuum_index_cleanup=true,
	vacuum_truncate=true,
	autovacuum_vacuum_threshold=50,
	autovacuum_vacuum_scale_factor=0.2,
	autovacuum_vacuum_insert_threshold=1000,
	autovacuum_vacuum_insert_scale_factor=0.2,
	autovacuum_analyze_threshold=50,
	autovacuum_analyze_scale_factor=0.1,
	autovacuum_vacuum_cost_delay=2,
	autovacuum_vacuum_cost_limit=200,
	autovacuum_freeze_min_age=50000000,
	autovacuum_freeze_max_age=200000000,
	autovacuum_freeze_table_age=150000000,
	autovacuum_multixact_freeze_min_age=5000000,
	autovacuum_multixact_freeze_max_age=400000000,
	autovacuum_multixact_freeze_table_age=150000000,
	log_autovacuum_min_duration=1000,
	toast.autovacuum_enabled=true,
	toast_tuple_target=2048,
	toast.vacuum_index_cleanup=true,
	toast.vacuum_truncate=true,
	toast.autovacuum_vacuum_threshold=50,
	toast.autovacuum_vacuum_scale_factor=0.2,
	toast.autovacuum_vacuum_insert_threshold=1000,
	toast.autovacuum_vacuum_insert_scale_factor=0.2,
	toast.autovacuum_vacuum_cost_delay=2,
	toast.autovacuum_vacuum_cost_limit=200,
	toast.autovacuum_freeze_min_age=50000000,
	toast.autovacuum_freeze_max_age=200000000,
	toast.autovacuum_freeze_table_age=150000000,
	toast.autovacuum_multixact_freeze_min_age=5000000,
	toast.autovacuum_multixact_freeze_max_age=400000000,
	toast.autovacuum_multixact_freeze_table_age=150000000,
	toast.log_autovacuum_min_duration=1000
)
TABLESPACE pg_default;

CREATE OR REPLACE TRIGGER trg_customer_touch BEFORE UPDATE OF display_name, status 
	ON core.customer
	FOR EACH ROW
	WHEN OLD.status IS DISTINCT FROM NEW.status
	EXECUTE FUNCTION core.set_updated_at();

CREATE TRIGGER trg_customer_audit AFTER INSERT OR DELETE
	ON core.customer
	REFERENCING NEW TABLE new_rows
	FOR EACH STATEMENT
	EXECUTE FUNCTION core.log_change();

CREATE CONSTRAINT TRIGGER trg_customer_constraint AFTER UPDATE
	ON core.customer
	FROM core.product
	DEFERRABLE
	INITIALLY DEFERRED
	FOR EACH ROW
	EXECUTE FUNCTION core.log_change();

CREATE TRIGGER trg_customer_truncate BEFORE TRUNCATE
	ON core.customer
	FOR EACH STATEMENT
	EXECUTE FUNCTION core.log_change();

CREATE TABLE core.product (
	product_id integer,
	sku varchar(40),
	parent_product_id integer,
	price numeric(10,2),
	"Order" varchar(10)
);

CREATE TABLE core.product_variant (
	variant_label varchar(30)
) INHERITS (product);

CREATE TEMPORARY TABLE core.session_cache (
	token uuid,
	payload json
);

CREATE TABLE core.metric_snapshot (
	metric_id integer,
	taken_at timestamp WITH TIME ZONE
) AS SELECT 1 AS metric_id, now() AS taken_at;

/*
CREATE TABLE core.retired_table (
	id integer
);
 */

CREATE VIEW core.v_product_tree
AS SELECT product_id, parent_product_id FROM core.product WHERE parent_product_id IS NULL
	UNION ALL
	SELECT p.product_id, p.parent_product_id FROM core.product p JOIN v_product_tree t ON p.parent_product_id = t.product_id;

CREATE TEMPORARY VIEW core.v_session
AS SELECT 1 AS one;

CREATE TRIGGER trg_v_session_insert INSTEAD OF INSERT
	ON core.v_session
	FOR EACH ROW
	EXECUTE FUNCTION core.log_change();

COMMENT ON SCHEMA core IS 'Core schema';

COMMENT ON TABLE core.type_catalog IS 'One column per data type and mode';

ALTER TABLE IF EXISTS core.customer ADD CONSTRAINT chk_customer_credit CHECK (credit_limit >= 0);

ALTER TABLE IF EXISTS core.customer ADD CONSTRAINT chk_customer_status CHECK (status IN ('new', 'active')) NO INHERIT;

ALTER TABLE IF EXISTS core.customer ADD CONSTRAINT  CHECK (customer_no > 0);

COMMENT ON TABLE core.customer IS 'Composite keys, indexes, triggers and storage options';

COMMENT ON TABLE core.product IS 'Business name differs from technical name';

ALTER TABLE IF EXISTS core.product_variant ADD CONSTRAINT chk_variant_label CHECK (variant_label <> '') NO INHERIT;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN id SET NOT NULL;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_required_comment SET NOT NULL;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_char SET DEFAULT 'abc';

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_varchar SET DEFAULT 'quoted';

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_text SET DEFAULT 'it''s'::text;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_bit SET DEFAULT E'B\'10101010\'';

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_smallint SET DEFAULT 0;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_integer SET DEFAULT -1;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_numeric SET DEFAULT 9.99;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_money SET DEFAULT 12.50;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_date SET DEFAULT CURRENT_DATE;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_timestamp SET DEFAULT now();

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_timestamptz SET DEFAULT '2026-01-01 00:00:00+00';

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_boolean SET DEFAULT true;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_int4range SET DEFAULT '[1,10)';

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_inet SET DEFAULT '127.0.0.1';

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_uuid SET DEFAULT gen_random_uuid();

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_jsonb SET DEFAULT '[]'::jsonb;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_xml SET DEFAULT '<a/>';

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_status SET DEFAULT draft;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_price_band SET DEFAULT [1,5);

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_amount SET DEFAULT 10;

ALTER TABLE IF EXISTS core.type_catalog ALTER COLUMN c_code SET DEFAULT ABC;

ALTER TABLE IF EXISTS core.type_catalog ADD CONSTRAINT c_checked_positive CHECK (c_checked > 0) NO INHERIT;

COMMENT ON COLUMN core.type_catalog.id IS 'Inline primary key, no name';

COMMENT ON COLUMN core.type_catalog.c_required_comment IS 'Column with NOT NULL and a comment';

ALTER TABLE IF EXISTS core.customer ALTER COLUMN region_code SET NOT NULL;

ALTER TABLE IF EXISTS core.customer ALTER COLUMN customer_no SET NOT NULL;

ALTER TABLE IF EXISTS core.customer ALTER COLUMN display_name SET NOT NULL;

ALTER TABLE IF EXISTS core.customer ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE IF EXISTS core.customer ALTER COLUMN status SET DEFAULT 'new';

ALTER TABLE IF EXISTS core.product ALTER COLUMN product_id SET NOT NULL;

ALTER TABLE IF EXISTS core.product ALTER COLUMN sku SET NOT NULL;

ALTER TABLE IF EXISTS core.product ALTER COLUMN price SET DEFAULT 0;

COMMENT ON COLUMN core.product."Order" IS 'Reserved word and mixed case as column name';

ALTER TABLE IF EXISTS core.type_catalog ADD CONSTRAINT type_catalog_pkey PRIMARY KEY (id);

ALTER TABLE IF EXISTS core.type_catalog ADD CONSTRAINT type_catalog_ukey UNIQUE (c_unique_inline);

ALTER TABLE IF EXISTS core.type_catalog ADD CONSTRAINT uk_type_catalog_c_unique_named UNIQUE NULLS NOT DISTINCT (c_unique_named) INCLUDE (c_integer) WITH (fillfactor=80) USING INDEX TABLESPACE pg_default DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE IF EXISTS core.customer ADD CONSTRAINT pk_customer PRIMARY KEY (region_code, customer_no) INCLUDE (display_name) WITH (fillfactor=70) USING INDEX TABLESPACE pg_default;

ALTER TABLE IF EXISTS core.customer ADD CONSTRAINT uk_customer_email_tenant UNIQUE NULLS NOT DISTINCT (email, tenant) INCLUDE (status) WITH (fillfactor=75) USING INDEX TABLESPACE pg_default DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE IF EXISTS core.customer ADD CONSTRAINT customer_ukey UNIQUE (tenant, display_name);

ALTER TABLE IF EXISTS core.product ADD CONSTRAINT pk_product PRIMARY KEY (product_id) INCLUDE (sku) WITH (fillfactor=90) USING INDEX TABLESPACE pg_default;

ALTER TABLE IF EXISTS core.product ADD CONSTRAINT product_ukey UNIQUE (sku);

ALTER TABLE IF EXISTS core.session_cache ADD CONSTRAINT session_cache_pkey PRIMARY KEY (token);

-- ALTER TABLE IF EXISTS core.retired_table ADD CONSTRAINT retired_table_pkey PRIMARY KEY (id);

ALTER TABLE IF EXISTS core.product ADD CONSTRAINT fk_product_parent FOREIGN KEY (parent_product_id) REFERENCES core.product(product_id) NOT DEFERRABLE;

CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_customer_name
 ON core.customer USING BTREE (display_name DESC NULLS LAST, created_at ASC NULLS FIRST) 
 INCLUDE (status)
 WITH (
	fillfactor=80,
	deduplicate_items=ON)
 TABLESPACE pg_default
 WHERE status <> 'retired';

COMMENT ON INDEX core.ix_customer_name IS 'Btree index comment';

CREATE UNIQUE INDEX uix_customer_email
 ON core.customer USING BTREE (email)
 NULLS NOT DISTINCT ;

CREATE INDEX ix_customer_lower_email
 ON core.customer USING BTREE (lower(email), (credit_limit * 2)) ;

CREATE INDEX ix_customer_hash
 ON core.customer USING HASH (tenant) 
 WITH (
	fillfactor=70);

CREATE INDEX ix_customer_period
 ON core.customer USING GIST (valid_period) 
 INCLUDE (customer_no)
 WITH (
	fillfactor=90,
	buffering=AUTO);

CREATE INDEX ix_customer_period_sp
 ON core.customer USING SPGIST (valid_period) 
 WITH (
	fillfactor=85);

CREATE INDEX ix_customer_profile
 ON core.customer USING GIN (profile) 
 WITH (
	fastupdate=ON,
	gin_pending_list_limit=4096);

CREATE INDEX ix_customer_created_brin
 ON core.customer USING BRIN (created_at) 
 WITH (
	pages_per_range=64,
	autosummarize=ON);

CREATE INDEX 
 ON core.customer USING BTREE (status) ;

/*
CREATE INDEX ix_customer_deactivated
 ON core.customer USING BTREE (tenant) ;
 */

CREATE INDEX ix_customer_search
 ON core.customer USING GIN (search_text) ;

CREATE INDEX ix_product_parent
 ON core.product USING BTREE (parent_product_id) ;
