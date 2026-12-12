\set ON_ERROR_STOP on
CREATE FUNCTION pg_temp.expect(p_sql text, p_error text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_msg text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    IF position(p_error IN v_msg) = 0 THEN RAISE EXCEPTION 'expected %, got %', p_error, v_msg; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'expected % but the statement succeeded: %', p_error, p_sql;
END $$;

DO $$
DECLARE
  own text; other text; eur text; id1 bigint; id2 bigint;
BEGIN
  SELECT rib INTO own   FROM nakhla.accounts WHERE id = 2;
  SELECT rib INTO other FROM nakhla.accounts WHERE id = 3;
  SELECT rib INTO eur   FROM nakhla.accounts WHERE id = 4;

  id1 := nakhla.transfer(1, 1, own, 1000, '', 'key-0000000000001');
  id2 := nakhla.transfer(1, 1, own, 1000, '', 'key-0000000000001');
  ASSERT id1 = id2, 'a repeated request must not pay twice';
  ASSERT (SELECT balance FROM nakhla.accounts WHERE id = 2) = 1000;

  PERFORM pg_temp.expect(format('SELECT nakhla.transfer(1,1,%L,2000,'''',''key-0000000000001'')', own), 'key_reused');
  PERFORM pg_temp.expect(format('SELECT nakhla.transfer(2,1,%L,100,'''',''key-0000000000002'')', other), 'account');
  PERFORM pg_temp.expect(format('SELECT nakhla.transfer(1,1,%L,-5,'''',''key-0000000000003'')', other), 'amount');
  PERFORM pg_temp.expect(format('SELECT nakhla.transfer(1,1,%L,100,'''',''key-0000000000004'')', eur), 'currency');
  PERFORM pg_temp.expect('SELECT nakhla.transfer(1,1,''00000000000000000000'',100,'''',''key-0000000000005'')', 'rib');
  PERFORM pg_temp.expect(format('SELECT nakhla.transfer(1,2,%L,5000,'''',''key-0000000000006'')', other), 'funds');
  PERFORM pg_temp.expect(format('SELECT nakhla.transfer(1,1,%L,20000001,'''',''key-0000000000007'')', other), 'limit');

  ASSERT nakhla.audit_verify() IS NULL, 'chain should be intact';
  PERFORM pg_temp.expect('UPDATE nakhla.audit_log SET event = ''x''', 'append-only');
  PERFORM pg_temp.expect('DELETE FROM nakhla.audit_log', 'append-only');

  -- Even someone who switches the trigger off is caught by the chain.
  ALTER TABLE nakhla.audit_log DISABLE TRIGGER audit_append_only;
  UPDATE nakhla.audit_log SET event = 'transfer:999' WHERE id = 1;
  ASSERT nakhla.audit_verify() = 1, 'tampering must be detected';
  UPDATE nakhla.audit_log SET event = 'transfer:' || id1 WHERE id = 1;
  ALTER TABLE nakhla.audit_log ENABLE TRIGGER audit_append_only;
  ASSERT nakhla.audit_verify() IS NULL;
END $$;

SET ROLE nakhla_app;
SELECT pg_temp.expect('UPDATE nakhla.accounts SET balance = 1', 'permission denied');
SELECT pg_temp.expect('SELECT nakhla.log_event(1, ''fake'')', 'permission denied');
RESET ROLE;
