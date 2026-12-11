CREATE DATABASE reference_db
	TEMPLATE template0
	ENCODING UTF8
	LC_COLLATE 'C'
	LC_CTYPE 'C'
	TABLESPACE 'pg_default';

CREATE SCHEMA "Mixed Schema";
SET search_path TO "Mixed Schema", public;

/*
CREATE TYPE "Mixed Schema".status_kind AS ENUM ('draft', 'active', 'retired');

COMMENT ON TYPE "Mixed Schema".status_kind IS 'Lifecycle state of a record';
 */

/*
CREATE TYPE "Mixed Schema".postal_address AS (
	street varchar(100),
	city text COLLATE "C",
	zip char(5),
	-- geo_point point
);

COMMENT ON TYPE "Mixed Schema".postal_address IS 'Composite type for an address';
 */

/*
CREATE TYPE "Mixed Schema".price_band AS RANGE (
	SUBTYPE=numeric,
	SUBTYPE_OPCLASS=numeric_ops,
	MULTIRANGE_TYPE_NAME=price_band_multi
);

COMMENT ON TYPE "Mixed Schema".price_band IS 'Range of prices';
 */

/*
CREATE TYPE "Mixed Schema".label_range AS RANGE (
	SUBTYPE=text,
	COLLATION=C
);

 */

/*
CREATE DOMAIN "Mixed Schema".positive_amount AS numeric(12,2)
	CONSTRAINT positive_amount_check CHECK (VALUE >= 0);

COMMENT ON DOMAIN "Mixed Schema".positive_amount IS 'Domain with NOT NULL, default and check';
 */

/*
CREATE DOMAIN "Mixed Schema".short_code AS varchar(10)
	COLLATE C
	CHECK (VALUE ~ '^[A-Z]+$');

 */

/*
CREATE TYPE "Mixed Schema".unused_kind AS ENUM ('a', 'b');

 */

CREATE TABLE "Mixed Schema"."Mixed Table" (
	"Mixed Id" integer,
	"user" text,
	"select" text
);

ALTER TABLE IF EXISTS "Mixed Schema"."Mixed Table" ADD CONSTRAINT "Mixed Table_pkey" PRIMARY KEY ("Mixed Id");

ALTER TABLE IF EXISTS "Mixed Schema"."Mixed Table" ADD CONSTRAINT "Mixed Table_ukey" UNIQUE ("select");

CREATE INDEX "Ix Mixed"
 ON "Mixed Schema"."Mixed Table" USING BTREE ("user") ;
