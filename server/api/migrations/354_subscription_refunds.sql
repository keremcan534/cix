-- İade edenler also lists refunded subscriptions (refunds.mjs, owners 2 Jan 2027: "2 iade var ama burada 1 kayıt
-- gösteriyor"): when the store took one back, how, the TL it was sold for, and who reached the person, as 242 did for
-- purchases. Ones refunded before get the moment their row ended and the price of the sale the finance panel got.
ALTER TABLE vip_subscriptions ADD COLUMN refunded_at timestamptz,
                              ADD COLUMN refund_kind text CHECK (refund_kind IN ('refund', 'chargeback')),
                              ADD COLUMN refund_tl numeric(12,2),
                              ADD COLUMN refund_contacted_at timestamptz,
                              ADD COLUMN refund_contacted_by uuid REFERENCES users(id),
                              ADD COLUMN refund_contact_note text CHECK (char_length(refund_contact_note) <= 500);
UPDATE vip_subscriptions v
   SET refunded_at = v.updated_at,
       refund_kind = coalesce((SELECT o.event->>'type' FROM finance_outbox o WHERE o.key = 'refund-vip-google-' || v.order_id AND o.event->>'type' IN ('refund', 'chargeback')), 'refund'),
       refund_tl = (SELECT (o.event->>'amount')::numeric FROM finance_outbox o WHERE o.key = 'vip-google-' || v.order_id AND o.event->>'currency' = 'TRY')
 WHERE v.state = 'revoked' AND v.platform = 'android';
CREATE INDEX vip_subscriptions_refunded ON vip_subscriptions (refunded_at DESC) WHERE refunded_at IS NOT NULL;
