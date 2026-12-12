-- PostgreSQL ledger for Nakhla Bank (fictional). Money is stored in centimes.
-- The application checks passwords and one-time codes; the database guards the money.
BEGIN;
CREATE SCHEMA nakhla;

CREATE TABLE nakhla.customers (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE nakhla.accounts (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES nakhla.customers,
  currency    text   NOT NULL CHECK (currency IN ('DZD', 'EUR')),
  rib         text   NOT NULL UNIQUE,
  balance     bigint NOT NULL DEFAULT 0 CHECK (balance >= 0)
);

CREATE TABLE nakhla.transfers (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id  bigint NOT NULL REFERENCES nakhla.customers,
  from_account bigint NOT NULL REFERENCES nakhla.accounts,
  to_rib       text   NOT NULL,
  amount       bigint NOT NULL CHECK (amount > 0),
  label        text   NOT NULL CHECK (length(label) <= 60),
  external     boolean NOT NULL,
  idem_key     text   NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, idem_key)
);

CREATE TABLE nakhla.audit_log (
  id          bigint PRIMARY KEY,
  customer_id bigint NOT NULL,
  at          timestamptz NOT NULL,
  event       text NOT NULL,
  prev_hash   bytea NOT NULL,
  hash        bytea NOT NULL
);

CREATE FUNCTION nakhla.rib_valid(p_rib text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF p_rib IS NULL OR p_rib !~ '^[0-9]{20}$' THEN RETURN false; END IF;
  RETURN right(p_rib, 2) = lpad((97 - mod((left(p_rib, 18) || '00')::numeric, 97))::text, 2, '0');
END $$;

ALTER TABLE nakhla.accounts ADD CONSTRAINT rib_key CHECK (nakhla.rib_valid(rib));

-- Each audit entry carries the hash of the one before it, so an edit or a gap shows.
CREATE FUNCTION nakhla.entry_hash(p_prev bytea, p_id bigint, p_customer bigint, p_at timestamptz, p_event text)
RETURNS bytea LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN sha256(p_prev || convert_to(concat_ws('|', p_id, p_customer, extract(epoch FROM p_at), p_event), 'UTF8'));
END $$;

CREATE FUNCTION nakhla.log_event(p_customer bigint, p_event text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_last nakhla.audit_log;
  v_id   bigint;
  v_prev bytea;
  v_at   timestamptz := clock_timestamp();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('nakhla.audit_log'));  -- one writer at a time
  SELECT * INTO v_last FROM nakhla.audit_log ORDER BY id DESC LIMIT 1;
  v_id   := coalesce(v_last.id, 0) + 1;
  v_prev := coalesce(v_last.hash, '\x00'::bytea);
  INSERT INTO nakhla.audit_log
  VALUES (v_id, p_customer, v_at, p_event, v_prev, nakhla.entry_hash(v_prev, v_id, p_customer, v_at, p_event));
END $$;

-- Returns the id of the first broken entry, or NULL when the whole chain is intact.
CREATE FUNCTION nakhla.audit_verify() RETURNS bigint
LANGUAGE plpgsql STABLE AS $$
DECLARE
  r      nakhla.audit_log;
  v_prev bytea  := '\x00'::bytea;
  v_id   bigint := 1;
BEGIN
  FOR r IN SELECT * FROM nakhla.audit_log ORDER BY id LOOP
    IF r.id <> v_id OR r.prev_hash <> v_prev
       OR r.hash <> nakhla.entry_hash(v_prev, r.id, r.customer_id, r.at, r.event) THEN
      RETURN v_id;
    END IF;
    v_prev := r.hash;
    v_id := v_id + 1;
  END LOOP;
  RETURN NULL;
END $$;

CREATE FUNCTION nakhla.no_rewrite() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'the audit log is append-only';
END $$;

CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON nakhla.audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION nakhla.no_rewrite();

/*
  Moves money in one transaction. Errors are short codes the application translates.
  Locks: the sender's customer row (daily limit), then both accounts in id order (no deadlock).
*/
CREATE FUNCTION nakhla.transfer(p_customer bigint, p_from bigint, p_to_rib text, p_amount bigint, p_label text, p_key text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = nakhla, pg_temp AS $$
DECLARE
  v_from     nakhla.accounts;
  v_to       nakhla.accounts;
  v_seen     nakhla.transfers;
  v_external boolean;
  v_today    bigint;
  v_id       bigint;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000000 THEN RAISE EXCEPTION 'amount'; END IF;
  IF p_label IS NULL OR length(p_label) > 60 THEN RAISE EXCEPTION 'label'; END IF;
  IF p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,64}$' THEN RAISE EXCEPTION 'key'; END IF;
  IF NOT nakhla.rib_valid(p_to_rib) THEN RAISE EXCEPTION 'rib'; END IF;

  PERFORM 1 FROM customers WHERE id = p_customer FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account'; END IF;

  SELECT * INTO v_seen FROM transfers WHERE customer_id = p_customer AND idem_key = p_key;
  IF FOUND THEN
    IF (v_seen.from_account, v_seen.to_rib, v_seen.amount) IS DISTINCT FROM (p_from, p_to_rib, p_amount) THEN
      RAISE EXCEPTION 'key_reused';
    END IF;
    RETURN v_seen.id;
  END IF;

  PERFORM 1 FROM accounts WHERE id = p_from OR rib = p_to_rib ORDER BY id FOR NO KEY UPDATE;
  SELECT * INTO v_from FROM accounts WHERE id = p_from AND customer_id = p_customer;
  IF NOT FOUND THEN RAISE EXCEPTION 'account'; END IF;
  SELECT * INTO v_to FROM accounts WHERE rib = p_to_rib;

  IF v_to.id = v_from.id THEN RAISE EXCEPTION 'account'; END IF;
  v_external := v_to.customer_id IS DISTINCT FROM p_customer;
  IF v_to.id IS NOT NULL AND v_to.currency <> v_from.currency THEN RAISE EXCEPTION 'currency'; END IF;

  IF v_external THEN
    IF v_from.currency <> 'DZD' THEN RAISE EXCEPTION 'currency'; END IF;
    SELECT coalesce(sum(amount), 0) INTO v_today FROM transfers
     WHERE customer_id = p_customer AND external
       AND (at AT TIME ZONE 'Africa/Algiers')::date = (now() AT TIME ZONE 'Africa/Algiers')::date;
    IF v_today + p_amount > 20000000 THEN RAISE EXCEPTION 'limit'; END IF;
  END IF;

  IF v_from.balance < p_amount THEN RAISE EXCEPTION 'funds'; END IF;

  UPDATE accounts SET balance = balance - p_amount WHERE id = v_from.id;
  IF v_to.id IS NOT NULL THEN
    UPDATE accounts SET balance = balance + p_amount WHERE id = v_to.id;
  END IF;

  INSERT INTO transfers (customer_id, from_account, to_rib, amount, label, external, idem_key)
  VALUES (p_customer, p_from, p_to_rib, p_amount, p_label, v_external, p_key)
  RETURNING id INTO v_id;
  PERFORM nakhla.log_event(p_customer, 'transfer:' || v_id);
  RETURN v_id;
END $$;

-- The application role may call transfer() and read; it cannot edit balances or history.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA nakhla FROM PUBLIC;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nakhla_app') THEN CREATE ROLE nakhla_app NOLOGIN; END IF;
END $$;
GRANT USAGE ON SCHEMA nakhla TO nakhla_app;
GRANT SELECT ON ALL TABLES IN SCHEMA nakhla TO nakhla_app;
GRANT EXECUTE ON FUNCTION nakhla.transfer(bigint, bigint, text, bigint, text, text), nakhla.rib_valid(text) TO nakhla_app;
COMMIT;
