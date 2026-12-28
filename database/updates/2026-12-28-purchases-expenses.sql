-- =====================================================================
-- Purchases and expenses: run ONCE on a database made before 2026-12-28.
-- A new database does not need it: schema.sql and seed.sql hold it already.
--
-- Run it as root (MySQL Workbench: File > Open SQL Script, then Execute).
-- It keeps all data. Take a backup first. If it stops with "Duplicate column
-- name 'request_key'", it was run before.
-- =====================================================================

USE madar_pos;
SET NAMES utf8mb4;

ALTER TABLE purchases
  ADD COLUMN request_key CHAR(36) NULL AFTER purchase_no,
  ADD COLUMN paid_on DATE NULL AFTER payment_status,
  ADD COLUMN payment_method_id BIGINT UNSIGNED NULL AFTER paid_on,
  ADD COLUMN paid_by BIGINT UNSIGNED NULL AFTER payment_method_id,
  ADD COLUMN cancelled_at DATETIME NULL AFTER received_at,
  ADD COLUMN cancelled_by BIGINT UNSIGNED NULL AFTER cancelled_at,
  ADD COLUMN cancel_reason VARCHAR(255) NULL AFTER cancelled_by,
  ADD UNIQUE KEY uq_purchases_request_key (request_key),
  ADD KEY ix_purchases_payment_method (payment_method_id),
  ADD KEY ix_purchases_paid_by (paid_by),
  ADD KEY ix_purchases_cancelled_by (cancelled_by),
  ADD CONSTRAINT fk_purchases_payment_method
    FOREIGN KEY (payment_method_id) REFERENCES payment_methods (id),
  ADD CONSTRAINT fk_purchases_paid_by
    FOREIGN KEY (paid_by) REFERENCES users (id),
  ADD CONSTRAINT fk_purchases_cancelled_by
    FOREIGN KEY (cancelled_by) REFERENCES users (id),
  DROP CHECK chk_purchases_receipt_fields;

ALTER TABLE purchases
  ADD CONSTRAINT chk_purchases_receipt_fields CHECK (
    (status = 'received' AND received_by IS NOT NULL
      AND received_at IS NOT NULL)
    OR (status = 'draft' AND received_by IS NULL
      AND received_at IS NULL)
    OR status = 'cancelled'
  ),
  ADD CONSTRAINT chk_purchases_payment_fields CHECK (
    payment_status = 'paid'
    OR (paid_on IS NULL AND payment_method_id IS NULL AND paid_by IS NULL)
  ),
  ADD CONSTRAINT chk_purchases_cancellation CHECK (
    (status = 'cancelled' AND cancelled_at IS NOT NULL
      AND cancelled_by IS NOT NULL AND cancel_reason IS NOT NULL
      AND TRIM(cancel_reason) <> '')
    OR
    (status <> 'cancelled' AND cancelled_at IS NULL
      AND cancelled_by IS NULL AND cancel_reason IS NULL)
  );

ALTER TABLE inventory_movements
  DROP CHECK chk_inventory_movements_one_source,
  DROP CHECK chk_inventory_movements_sign,
  MODIFY movement_type ENUM(
    'purchase', 'sale', 'sale_cancellation',
    'internal_consumption', 'damaged', 'stock_count',
    'purchase_cancellation'
  ) NOT NULL,
  ADD UNIQUE KEY uq_movements_purchase_line_type (purchase_line_id, movement_type),
  DROP KEY uq_movements_purchase_line;

ALTER TABLE inventory_movements
  ADD CONSTRAINT chk_inventory_movements_one_source CHECK (
    (movement_type IN ('purchase', 'purchase_cancellation')
      AND purchase_line_id IS NOT NULL
      AND invoice_line_id IS NULL AND operation_line_id IS NULL
      AND stock_count_line_id IS NULL)
    OR
    (movement_type IN ('sale', 'sale_cancellation')
      AND invoice_line_id IS NOT NULL AND purchase_line_id IS NULL
      AND operation_line_id IS NULL AND stock_count_line_id IS NULL)
    OR
    (movement_type IN ('internal_consumption', 'damaged')
      AND operation_line_id IS NOT NULL AND purchase_line_id IS NULL
      AND invoice_line_id IS NULL AND stock_count_line_id IS NULL)
    OR
    (movement_type = 'stock_count' AND stock_count_line_id IS NOT NULL
      AND purchase_line_id IS NULL AND invoice_line_id IS NULL
      AND operation_line_id IS NULL)
  ),
  ADD CONSTRAINT chk_inventory_movements_sign CHECK (
    (movement_type IN ('purchase', 'sale_cancellation') AND quantity_delta > 0)
    OR
    (movement_type IN ('sale', 'internal_consumption', 'damaged',
      'purchase_cancellation') AND quantity_delta < 0)
    OR
    (movement_type = 'stock_count' AND quantity_delta <> 0)
  );

ALTER TABLE expenses
  ADD COLUMN cancelled_at DATETIME NULL AFTER notes,
  ADD COLUMN cancelled_by BIGINT UNSIGNED NULL AFTER cancelled_at,
  ADD COLUMN cancel_reason VARCHAR(255) NULL AFTER cancelled_by,
  ADD KEY ix_expenses_cancelled_by (cancelled_by),
  ADD CONSTRAINT fk_expenses_cancelled_by
    FOREIGN KEY (cancelled_by) REFERENCES users (id),
  ADD CONSTRAINT chk_expenses_cancellation CHECK (
    (cancelled_at IS NULL AND cancelled_by IS NULL AND cancel_reason IS NULL)
    OR
    (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL
      AND cancel_reason IS NOT NULL AND TRIM(cancel_reason) <> '')
  );

INSERT IGNORE INTO permissions (code, description) VALUES
  ('purchases.pay', 'تسجيل دفع فاتورة الشراء الآجلة'),
  ('purchases.cancel', 'إلغاء فاتورة شراء خاطئة');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles AS r
JOIN permissions AS p ON p.code IN ('purchases.pay', 'purchases.cancel')
WHERE r.code = 'admin' OR (r.code = 'finance' AND p.code = 'purchases.pay');

DELIMITER $$

DROP TRIGGER IF EXISTS trg_purchases_before_update$$
CREATE TRIGGER trg_purchases_before_update
BEFORE UPDATE ON purchases
FOR EACH ROW
BEGIN
  DECLARE v_expected DECIMAL(12,2);
  DECLARE v_line_count INT;

  IF OLD.status = 'cancelled' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A cancelled purchase cannot be changed';
  END IF;

  -- A received purchase: only due -> paid (settling the supplier) and
  -- cancelling are allowed, one at a time.
  IF OLD.status = 'received' THEN
    IF NEW.status NOT IN ('received', 'cancelled')
      OR NEW.purchase_no <> OLD.purchase_no
      OR NEW.supplier_id <> OLD.supplier_id
      OR NOT (NEW.supplier_reference <=> OLD.supplier_reference)
      OR NEW.purchase_date <> OLD.purchase_date
      OR NEW.total_cost <> OLD.total_cost
      OR NOT (NEW.received_by <=> OLD.received_by)
      OR NOT (NEW.received_at <=> OLD.received_at)
      OR ((NEW.payment_status <> OLD.payment_status
          OR NOT (NEW.paid_on <=> OLD.paid_on)
          OR NOT (NEW.payment_method_id <=> OLD.payment_method_id)
          OR NOT (NEW.paid_by <=> OLD.paid_by))
        AND NOT (OLD.payment_status = 'due' AND NEW.payment_status = 'paid'
          AND NEW.status = 'received')) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A received purchase can only be marked as paid or cancelled';
    END IF;
  END IF;

  SELECT COALESCE(SUM(line_total), 0) INTO v_expected
  FROM purchase_lines WHERE purchase_id = OLD.id;
  IF NEW.total_cost <> v_expected THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Purchase total must equal the sum of its lines';
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'received' THEN
    SELECT COUNT(*) INTO v_line_count
    FROM purchase_lines WHERE purchase_id = OLD.id;
    IF v_line_count = 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A purchase needs lines before receipt';
    END IF;
  END IF;
END$$

DROP TRIGGER IF EXISTS trg_purchases_after_update$$
CREATE TRIGGER trg_purchases_after_update
AFTER UPDATE ON purchases
FOR EACH ROW
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'received' THEN
    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta, purchase_line_id, created_by
    )
    SELECT pl.product_id, 'purchase', pl.quantity, pl.id, NEW.received_by
    FROM purchase_lines AS pl
    WHERE pl.purchase_id = NEW.id;
  END IF;

  IF OLD.status = 'received' AND NEW.status = 'cancelled' THEN
    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta, purchase_line_id, created_by
    )
    SELECT pl.product_id, 'purchase_cancellation', -pl.quantity, pl.id,
           NEW.cancelled_by
    FROM purchase_lines AS pl
    WHERE pl.purchase_id = NEW.id;
  END IF;
END$$

DROP TRIGGER IF EXISTS trg_inventory_movements_before_insert$$
CREATE TRIGGER trg_inventory_movements_before_insert
BEFORE INSERT ON inventory_movements
FOR EACH ROW
BEGIN
  DECLARE v_source_product BIGINT UNSIGNED;
  DECLARE v_source_status VARCHAR(24);
  DECLARE v_source_type VARCHAR(32);
  DECLARE v_source_quantity DECIMAL(14,3);
  DECLARE v_deduct BOOLEAN;
  DECLARE v_sold DECIMAL(14,3);
  DECLARE v_current_stock DECIMAL(14,3);
  DECLARE v_expected DECIMAL(14,3);

  IF NEW.purchase_line_id IS NOT NULL THEN
    SELECT pl.product_id, p.status, pl.quantity
      INTO v_source_product, v_source_status, v_source_quantity
    FROM purchase_lines AS pl
    JOIN purchases AS p ON p.id = pl.purchase_id
    WHERE pl.id = NEW.purchase_line_id;
    IF v_source_product <> NEW.product_id
      OR (NEW.movement_type = 'purchase' AND (v_source_status <> 'received'
        OR NEW.quantity_delta <> v_source_quantity))
      OR (NEW.movement_type = 'purchase_cancellation'
        AND (v_source_status <> 'cancelled'
          OR NEW.quantity_delta <> -v_source_quantity)) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Purchase movement must match one received or cancelled purchase line';
    END IF;

  ELSEIF NEW.invoice_line_id IS NOT NULL THEN
    SELECT il.product_id, i.status, il.line_type, il.quantity, pr.deduct_on_sale
      INTO v_source_product, v_source_status, v_source_type,
           v_source_quantity, v_deduct
    FROM invoice_lines AS il
    JOIN invoices AS i ON i.id = il.invoice_id
    LEFT JOIN products AS pr ON pr.id = il.product_id
    WHERE il.id = NEW.invoice_line_id;

    IF v_source_type <> 'product' OR v_source_product <> NEW.product_id THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An invoice movement must match a product line';
    END IF;

    IF NEW.movement_type = 'sale' AND (
        v_source_status <> 'paid' OR NOT v_deduct
        OR NEW.quantity_delta <> -v_source_quantity) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Sale movement must match a stock-deducted line on a paid invoice';
    END IF;

    IF NEW.movement_type = 'sale_cancellation' THEN
      SELECT quantity_delta INTO v_sold
      FROM inventory_movements
      WHERE invoice_line_id = NEW.invoice_line_id AND movement_type = 'sale';
      IF v_source_status <> 'cancelled' OR v_sold IS NULL
        OR NEW.quantity_delta <> -v_sold THEN
        SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'A sale cancellation must give back exactly what the sale took';
      END IF;
    END IF;

  ELSEIF NEW.operation_line_id IS NOT NULL THEN
    SELECT ol.product_id, op.status, op.operation_type, ol.quantity
      INTO v_source_product, v_source_status, v_source_type, v_source_quantity
    FROM inventory_operation_lines AS ol
    JOIN inventory_operations AS op ON op.id = ol.operation_id
    WHERE ol.id = NEW.operation_line_id;
    IF v_source_status <> 'posted' OR v_source_product <> NEW.product_id
      OR NEW.movement_type <> v_source_type
      OR NEW.quantity_delta <> -v_source_quantity THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Inventory operation movement must match its posted line';
    END IF;

  ELSEIF NEW.stock_count_line_id IS NOT NULL THEN
    SELECT scl.product_id, sc.status, scl.adjustment_quantity,
           scl.expected_quantity
      INTO v_source_product, v_source_status, v_source_quantity, v_expected
    FROM stock_count_lines AS scl
    JOIN stock_counts AS sc ON sc.id = scl.stock_count_id
    WHERE scl.id = NEW.stock_count_line_id;
    SELECT quantity_on_hand INTO v_current_stock
    FROM product_stock WHERE product_id = NEW.product_id FOR UPDATE;
    IF v_source_status <> 'posted' OR v_source_product <> NEW.product_id
      OR NEW.quantity_delta <> v_source_quantity
      OR v_current_stock <> v_expected THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Stock count is out of date or does not match its posted line';
    END IF;
  END IF;
END$$

DROP TRIGGER IF EXISTS trg_expenses_before_update$$
CREATE TRIGGER trg_expenses_before_update
BEFORE UPDATE ON expenses
FOR EACH ROW
BEGIN
  IF OLD.cancelled_at IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A cancelled expense cannot be changed';
  END IF;
END$$

DROP TRIGGER IF EXISTS trg_expenses_before_delete$$
CREATE TRIGGER trg_expenses_before_delete
BEFORE DELETE ON expenses
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Expenses are never deleted; cancel them instead';
END$$

DELIMITER ;

SELECT 'تم تحديث القاعدة' AS result;
