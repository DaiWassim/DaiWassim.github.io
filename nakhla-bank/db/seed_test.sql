INSERT INTO nakhla.customers (name) VALUES ('Amina'), ('Karim');
INSERT INTO nakhla.accounts (customer_id, currency, rib, balance)
SELECT c, cur, base || lpad((97 - mod((base || '00')::numeric, 97))::text, 2, '0'), bal
FROM (VALUES (1, 'DZD', '999001230000000001', 50000000::bigint), (1, 'DZD', '999001230000000002', 0),
             (2, 'DZD', '999001230000000003', 1000), (1, 'EUR', '999001230000000004', 1000)) v(c, cur, base, bal);
