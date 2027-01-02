-- Undo of 354_subscription_refunds.sql: who was reached about a refunded subscription goes; the subscriptions stay.
DROP INDEX vip_subscriptions_refunded;
ALTER TABLE vip_subscriptions DROP COLUMN refund_contact_note, DROP COLUMN refund_contacted_by, DROP COLUMN refund_contacted_at,
                              DROP COLUMN refund_tl, DROP COLUMN refund_kind, DROP COLUMN refunded_at;
