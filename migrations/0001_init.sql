CREATE TABLE IF NOT EXISTS storekit_notifications (
  notification_uuid TEXT PRIMARY KEY,
  environment TEXT NOT NULL,
  notification_type TEXT,
  subtype TEXT,
  signed_payload TEXT NOT NULL,
  received_at_ms INTEGER NOT NULL,
  verify_status TEXT NOT NULL,
  verify_error TEXT,
  product_id TEXT,
  transaction_id TEXT,
  original_transaction_id TEXT,
  app_account_token TEXT,
  purchase_date_ms INTEGER,
  expires_date_ms INTEGER,
  original_purchase_date_ms INTEGER,
  offer_type INTEGER,
  offer_identifier TEXT,
  offer_discount_type TEXT,
  offer_period TEXT,
  storefront TEXT,
  storefront_id TEXT,
  currency TEXT,
  price_milli INTEGER,
  transaction_reason TEXT,
  ownership_type TEXT,
  web_order_line_item_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_storekit_notifications_environment
ON storekit_notifications (environment);

CREATE INDEX IF NOT EXISTS idx_storekit_notifications_verify_status
ON storekit_notifications (verify_status);

CREATE INDEX IF NOT EXISTS idx_storekit_notifications_received_at
ON storekit_notifications (received_at_ms);

CREATE INDEX IF NOT EXISTS idx_storekit_notifications_storefront
ON storekit_notifications (storefront);
