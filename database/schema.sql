CREATE DATABASE IF NOT EXISTS madar_pos
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE madar_pos;
SET NAMES utf8mb4;

CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(100) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB;

CREATE TABLE roles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(255) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_name (name)
) ENGINE=InnoDB;

CREATE TABLE permissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(100) NOT NULL,
  description VARCHAR(255) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_code (code)
) ENGINE=InnoDB;

CREATE TABLE user_roles (
  user_id BIGINT UNSIGNED NOT NULL,
  role_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, role_id),
  CONSTRAINT fk_user_roles_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_roles_role
    FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE role_permissions (
  role_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_role_permissions_role
    FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_role_permissions_permission
    FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE customers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NULL,
  email VARCHAR(254) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_customers_name (full_name),
  KEY ix_customers_phone (phone)
) ENGINE=InnoDB;

CREATE TABLE product_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_categories_name (name)
) ENGINE=InnoDB;

CREATE TABLE products (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  category_id BIGINT UNSIGNED NULL,
  sku VARCHAR(80) NOT NULL,
  name VARCHAR(150) NOT NULL,
  unit_name VARCHAR(40) NOT NULL,
  selling_price DECIMAL(14,2) NULL,
  reorder_level DECIMAL(14,3) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_products_sku (sku),
  KEY ix_products_category (category_id),
  CONSTRAINT fk_products_category
    FOREIGN KEY (category_id) REFERENCES product_categories (id)
    ON DELETE SET NULL,
  CONSTRAINT chk_products_selling_price
    CHECK (selling_price IS NULL OR selling_price >= 0),
  CONSTRAINT chk_products_reorder_level
    CHECK (reorder_level >= 0)
) ENGINE=InnoDB;

CREATE TABLE product_stock (
  product_id BIGINT UNSIGNED NOT NULL,
  quantity_on_hand DECIMAL(14,3) NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (product_id),
  CONSTRAINT fk_product_stock_product
    FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_product_stock_nonnegative
    CHECK (quantity_on_hand >= 0)
) ENGINE=InnoDB;

CREATE TABLE services (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  unit_price DECIMAL(14,2) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_services_name (name),
  CONSTRAINT chk_services_unit_price
    CHECK (unit_price IS NULL OR unit_price >= 0)
) ENGINE=InnoDB;

-- Prices remain nullable until approved. Plan pricing is stored as an amount;
-- this schema does not multiply it by card count or calculate validity dates.
CREATE TABLE subscription_plans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  duration_unit ENUM('day', 'week', 'month') NOT NULL,
  duration_count SMALLINT UNSIGNED NOT NULL,
  configured_price DECIMAL(14,2) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscription_plans_name (name),
  CONSTRAINT chk_subscription_plan_duration
    CHECK (duration_count > 0),
  CONSTRAINT chk_subscription_plan_price
    CHECK (configured_price IS NULL OR configured_price >= 0)
) ENGINE=InnoDB;

CREATE TABLE suppliers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_suppliers_name (name)
) ENGINE=InnoDB;

CREATE TABLE payment_methods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  display_name VARCHAR(100) NOT NULL,
  account_label VARCHAR(100) NULL,
  account_identifier VARCHAR(150) NULL,
  qr_payload TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_methods_code (code),
  CONSTRAINT chk_payment_methods_active_config CHECK (
    is_active = FALSE
    OR account_identifier IS NOT NULL
    OR qr_payload IS NOT NULL
  )
) ENGINE=InnoDB;

CREATE TABLE invoices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_no VARCHAR(40) NOT NULL,
  customer_id BIGINT UNSIGNED NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  status ENUM('draft', 'awaiting_payment', 'paid', 'cancelled')
    NOT NULL DEFAULT 'draft',
  total_amount DECIMAL(14,2) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoices_invoice_no (invoice_no),
  KEY ix_invoices_customer_created (customer_id, created_at),
  KEY ix_invoices_status_created (status, created_at),
  CONSTRAINT fk_invoices_customer
    FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
  CONSTRAINT fk_invoices_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT chk_invoices_total CHECK (total_amount >= 0),
  CONSTRAINT chk_invoices_paid_at CHECK (
    (status = 'paid' AND paid_at IS NOT NULL)
    OR (status <> 'paid' AND paid_at IS NULL)
  )
) ENGINE=InnoDB;

CREATE TABLE subscriptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
  invoice_line_id BIGINT UNSIGNED NOT NULL,
  renewal_of_id BIGINT UNSIGNED NULL,
  card_count SMALLINT UNSIGNED NOT NULL,
  status ENUM('active', 'expired', 'cancelled') NOT NULL DEFAULT 'active',
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  cancelled_at DATETIME NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscriptions_invoice_line (invoice_line_id),
  KEY ix_subscriptions_customer_status (customer_id, status),
  KEY ix_subscriptions_end_status (ends_at, status),
  KEY ix_subscriptions_renewal (renewal_of_id),
  CONSTRAINT fk_subscriptions_customer
    FOREIGN KEY (customer_id) REFERENCES customers (id),
  CONSTRAINT fk_subscriptions_plan
    FOREIGN KEY (plan_id) REFERENCES subscription_plans (id),
  CONSTRAINT fk_subscriptions_renewal
    FOREIGN KEY (renewal_of_id) REFERENCES subscriptions (id)
    ON DELETE SET NULL,
  CONSTRAINT fk_subscriptions_cancelled_by
    FOREIGN KEY (cancelled_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_subscriptions_card_count CHECK (card_count > 0),
  CONSTRAINT chk_subscriptions_dates CHECK (ends_at > starts_at),
  CONSTRAINT chk_subscriptions_cancellation CHECK (
    (status = 'cancelled' AND cancelled_at IS NOT NULL
      AND cancelled_by IS NOT NULL)
    OR (status <> 'cancelled' AND cancelled_at IS NULL
      AND cancelled_by IS NULL)
  )
) ENGINE=InnoDB;

CREATE TABLE invoice_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_id BIGINT UNSIGNED NOT NULL,
  line_type ENUM('product', 'service', 'subscription_plan') NOT NULL,
  product_id BIGINT UNSIGNED NULL,
  service_id BIGINT UNSIGNED NULL,
  plan_id BIGINT UNSIGNED NULL,
  subscription_parent_line_id BIGINT UNSIGNED NULL,
  renewal_of_subscription_id BIGINT UNSIGNED NULL,
  subscription_card_count SMALLINT UNSIGNED NULL,
  item_name_snapshot VARCHAR(160) NOT NULL,
  quantity DECIMAL(14,3) NOT NULL,
  unit_price DECIMAL(14,2) NOT NULL,
  line_total DECIMAL(14,2) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_invoice_lines_invoice (invoice_id),
  KEY ix_invoice_lines_product (product_id),
  KEY ix_invoice_lines_service (service_id),
  KEY ix_invoice_lines_plan (plan_id),
  KEY ix_invoice_lines_subscription_parent (subscription_parent_line_id),
  KEY ix_invoice_lines_renewal (renewal_of_subscription_id),
  CONSTRAINT fk_invoice_lines_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoices (id),
  CONSTRAINT fk_invoice_lines_product
    FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_invoice_lines_service
    FOREIGN KEY (service_id) REFERENCES services (id),
  CONSTRAINT fk_invoice_lines_plan
    FOREIGN KEY (plan_id) REFERENCES subscription_plans (id),
  CONSTRAINT fk_invoice_lines_subscription_parent
    FOREIGN KEY (subscription_parent_line_id) REFERENCES invoice_lines (id),
  CONSTRAINT fk_invoice_lines_renewal
    FOREIGN KEY (renewal_of_subscription_id) REFERENCES subscriptions (id),
  CONSTRAINT chk_invoice_lines_item_reference CHECK (
    (line_type = 'product' AND product_id IS NOT NULL
      AND service_id IS NULL AND plan_id IS NULL
      AND subscription_parent_line_id IS NULL
      AND renewal_of_subscription_id IS NULL
      AND subscription_card_count IS NULL)
    OR
    (line_type = 'service' AND product_id IS NULL
      AND service_id IS NOT NULL AND plan_id IS NULL
      AND renewal_of_subscription_id IS NULL
      AND subscription_card_count IS NULL)
    OR
    (line_type = 'subscription_plan' AND product_id IS NULL
      AND service_id IS NULL AND plan_id IS NOT NULL
      AND subscription_parent_line_id IS NULL
      AND subscription_card_count IS NOT NULL
      AND subscription_card_count > 0)
  ),
  CONSTRAINT chk_invoice_lines_quantity CHECK (
    quantity > 0
    AND (line_type <> 'subscription_plan' OR quantity = 1)
  ),
  CONSTRAINT chk_invoice_lines_amounts CHECK (
    unit_price >= 0 AND line_total >= 0
    AND line_total = ROUND(quantity * unit_price, 2)
  ),
  CONSTRAINT chk_invoice_lines_renewal_type CHECK (
    renewal_of_subscription_id IS NULL OR line_type = 'subscription_plan'
  ),
  CONSTRAINT chk_invoice_lines_parent_type CHECK (
    subscription_parent_line_id IS NULL OR line_type = 'service'
  ),
  CONSTRAINT chk_invoice_lines_not_own_parent CHECK (
    subscription_parent_line_id IS NULL
    OR subscription_parent_line_id <> id
  )
) ENGINE=InnoDB;

ALTER TABLE subscriptions
  ADD CONSTRAINT fk_subscriptions_invoice_line
    FOREIGN KEY (invoice_line_id) REFERENCES invoice_lines (id);

CREATE TABLE subscription_cards (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  subscription_id BIGINT UNSIGNED NOT NULL,
  card_number VARCHAR(80) NOT NULL,
  status ENUM('active', 'expired', 'cancelled') NOT NULL DEFAULT 'active',
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  valid_from DATETIME NOT NULL,
  valid_until DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscription_cards_number (card_number),
  KEY ix_subscription_cards_subscription (subscription_id),
  CONSTRAINT fk_subscription_cards_subscription
    FOREIGN KEY (subscription_id) REFERENCES subscriptions (id),
  CONSTRAINT chk_subscription_cards_dates CHECK (valid_until > valid_from)
) ENGINE=InnoDB;

CREATE TABLE subscription_services (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  subscription_id BIGINT UNSIGNED NOT NULL,
  service_id BIGINT UNSIGNED NOT NULL,
  invoice_line_id BIGINT UNSIGNED NOT NULL,
  quantity DECIMAL(14,3) NOT NULL,
  unit_price_snapshot DECIMAL(14,2) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscription_services_invoice_line (invoice_line_id),
  KEY ix_subscription_services_subscription (subscription_id),
  CONSTRAINT fk_subscription_services_subscription
    FOREIGN KEY (subscription_id) REFERENCES subscriptions (id),
  CONSTRAINT fk_subscription_services_service
    FOREIGN KEY (service_id) REFERENCES services (id),
  CONSTRAINT fk_subscription_services_invoice_line
    FOREIGN KEY (invoice_line_id) REFERENCES invoice_lines (id),
  CONSTRAINT chk_subscription_services_values CHECK (
    quantity > 0 AND unit_price_snapshot >= 0
  )
) ENGINE=InnoDB;

CREATE TABLE payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_id BIGINT UNSIGNED NOT NULL,
  payment_method_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  status ENUM('pending', 'confirmed', 'rejected') NOT NULL DEFAULT 'pending',
  provider_reference VARCHAR(150) NULL,
  confirmed_invoice_id BIGINT UNSIGNED
    GENERATED ALWAYS AS (
      CASE WHEN status = 'confirmed' THEN invoice_id ELSE NULL END
    ) STORED,
  confirmed_by BIGINT UNSIGNED NULL,
  confirmed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payments_one_confirmation (confirmed_invoice_id),
  KEY ix_payments_invoice_created (invoice_id, created_at),
  KEY ix_payments_method_created (payment_method_id, created_at),
  CONSTRAINT fk_payments_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoices (id),
  CONSTRAINT fk_payments_method
    FOREIGN KEY (payment_method_id) REFERENCES payment_methods (id),
  CONSTRAINT fk_payments_confirmed_by
    FOREIGN KEY (confirmed_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_payments_amount CHECK (amount >= 0),
  CONSTRAINT chk_payments_confirmation_fields CHECK (
    (status = 'confirmed' AND confirmed_by IS NOT NULL
      AND confirmed_at IS NOT NULL)
    OR
    (status <> 'confirmed' AND confirmed_by IS NULL
      AND confirmed_at IS NULL)
  )
) ENGINE=InnoDB;

CREATE TABLE purchases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  supplier_id BIGINT UNSIGNED NOT NULL,
  purchase_date DATETIME NOT NULL,
  status ENUM('draft', 'received', 'cancelled') NOT NULL DEFAULT 'draft',
  created_by BIGINT UNSIGNED NOT NULL,
  received_by BIGINT UNSIGNED NULL,
  received_at DATETIME NULL,
  total_cost DECIMAL(14,2) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_purchases_supplier_date (supplier_id, purchase_date),
  KEY ix_purchases_status_date (status, purchase_date),
  CONSTRAINT fk_purchases_supplier
    FOREIGN KEY (supplier_id) REFERENCES suppliers (id),
  CONSTRAINT fk_purchases_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_purchases_received_by
    FOREIGN KEY (received_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT chk_purchases_total CHECK (total_cost >= 0),
  CONSTRAINT chk_purchases_receipt_fields CHECK (
    (status = 'received' AND received_by IS NOT NULL
      AND received_at IS NOT NULL)
    OR (status <> 'received' AND received_by IS NULL
      AND received_at IS NULL)
  )
) ENGINE=InnoDB;

CREATE TABLE purchase_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purchase_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  quantity DECIMAL(14,3) NOT NULL,
  unit_cost DECIMAL(14,2) NOT NULL,
  line_total DECIMAL(14,2)
    GENERATED ALWAYS AS (ROUND(quantity * unit_cost, 2)) STORED,
  PRIMARY KEY (id),
  KEY ix_purchase_lines_purchase (purchase_id),
  KEY ix_purchase_lines_product (product_id),
  CONSTRAINT fk_purchase_lines_purchase
    FOREIGN KEY (purchase_id) REFERENCES purchases (id),
  CONSTRAINT fk_purchase_lines_product
    FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_purchase_lines_values CHECK (
    quantity > 0 AND unit_cost >= 0
  )
) ENGINE=InnoDB;

CREATE TABLE inventory_operations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  operation_type ENUM('internal_consumption', 'damaged') NOT NULL,
  status ENUM('draft', 'posted', 'cancelled') NOT NULL DEFAULT 'draft',
  created_by BIGINT UNSIGNED NOT NULL,
  posted_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  posted_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_inventory_operations_status_created (status, created_at),
  CONSTRAINT fk_inventory_operations_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_inventory_operations_posted_by
    FOREIGN KEY (posted_by) REFERENCES users (id),
  CONSTRAINT chk_inventory_operations_posted_at CHECK (
    (status = 'posted' AND posted_at IS NOT NULL
      AND posted_by IS NOT NULL)
    OR (status <> 'posted' AND posted_at IS NULL
      AND posted_by IS NULL)
  )
) ENGINE=InnoDB;

CREATE TABLE inventory_operation_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  operation_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  quantity DECIMAL(14,3) NOT NULL,
  reason VARCHAR(255) NULL,
  PRIMARY KEY (id),
  KEY ix_inventory_operation_lines_operation (operation_id),
  KEY ix_inventory_operation_lines_product (product_id),
  CONSTRAINT fk_inventory_operation_lines_operation
    FOREIGN KEY (operation_id) REFERENCES inventory_operations (id),
  CONSTRAINT fk_inventory_operation_lines_product
    FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_inventory_operation_lines_quantity CHECK (quantity > 0)
) ENGINE=InnoDB;

CREATE TABLE stock_counts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  status ENUM('draft', 'posted', 'cancelled') NOT NULL DEFAULT 'draft',
  created_by BIGINT UNSIGNED NOT NULL,
  posted_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  posted_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_stock_counts_status_created (status, created_at),
  CONSTRAINT fk_stock_counts_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_stock_counts_posted_by
    FOREIGN KEY (posted_by) REFERENCES users (id),
  CONSTRAINT chk_stock_counts_posted_at CHECK (
    (status = 'posted' AND posted_at IS NOT NULL
      AND posted_by IS NOT NULL)
    OR (status <> 'posted' AND posted_at IS NULL
      AND posted_by IS NULL)
  )
) ENGINE=InnoDB;

CREATE TABLE stock_count_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  stock_count_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  expected_quantity DECIMAL(14,3) NOT NULL,
  counted_quantity DECIMAL(14,3) NOT NULL,
  adjustment_quantity DECIMAL(14,3)
    GENERATED ALWAYS AS (counted_quantity - expected_quantity) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_count_product (stock_count_id, product_id),
  KEY ix_stock_count_lines_product (product_id),
  CONSTRAINT fk_stock_count_lines_count
    FOREIGN KEY (stock_count_id) REFERENCES stock_counts (id),
  CONSTRAINT fk_stock_count_lines_product
    FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT chk_stock_count_lines_values CHECK (
    expected_quantity >= 0 AND counted_quantity >= 0
  )
) ENGINE=InnoDB;

CREATE TABLE return_documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  return_type ENUM('customer', 'supplier') NOT NULL,
  invoice_id BIGINT UNSIGNED NULL,
  purchase_id BIGINT UNSIGNED NULL,
  status ENUM('draft', 'posted', 'cancelled') NOT NULL DEFAULT 'draft',
  created_by BIGINT UNSIGNED NOT NULL,
  posted_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  posted_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_return_documents_invoice (invoice_id),
  KEY ix_return_documents_purchase (purchase_id),
  KEY ix_return_documents_status_created (status, created_at),
  CONSTRAINT fk_return_documents_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoices (id),
  CONSTRAINT fk_return_documents_purchase
    FOREIGN KEY (purchase_id) REFERENCES purchases (id),
  CONSTRAINT fk_return_documents_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_return_documents_posted_by
    FOREIGN KEY (posted_by) REFERENCES users (id),
  CONSTRAINT chk_return_documents_source CHECK (
    (return_type = 'customer' AND invoice_id IS NOT NULL
      AND purchase_id IS NULL)
    OR
    (return_type = 'supplier' AND invoice_id IS NULL
      AND purchase_id IS NOT NULL)
  ),
  CONSTRAINT chk_return_documents_posted_at CHECK (
    (status = 'posted' AND posted_at IS NOT NULL
      AND posted_by IS NOT NULL)
    OR (status <> 'posted' AND posted_at IS NULL
      AND posted_by IS NULL)
  )
) ENGINE=InnoDB;

CREATE TABLE return_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  return_document_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  invoice_line_id BIGINT UNSIGNED NULL,
  purchase_line_id BIGINT UNSIGNED NULL,
  quantity DECIMAL(14,3) NOT NULL,
  unit_value_snapshot DECIMAL(14,2) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_return_lines_document (return_document_id),
  KEY ix_return_lines_invoice_line (invoice_line_id),
  KEY ix_return_lines_purchase_line (purchase_line_id),
  KEY ix_return_lines_product (product_id),
  CONSTRAINT fk_return_lines_document
    FOREIGN KEY (return_document_id) REFERENCES return_documents (id),
  CONSTRAINT fk_return_lines_product
    FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_return_lines_invoice_line
    FOREIGN KEY (invoice_line_id) REFERENCES invoice_lines (id),
  CONSTRAINT fk_return_lines_purchase_line
    FOREIGN KEY (purchase_line_id) REFERENCES purchase_lines (id),
  CONSTRAINT chk_return_lines_source CHECK (
    (invoice_line_id IS NOT NULL AND purchase_line_id IS NULL)
    OR
    (invoice_line_id IS NULL AND purchase_line_id IS NOT NULL)
  ),
  CONSTRAINT chk_return_lines_values CHECK (
    quantity > 0 AND unit_value_snapshot >= 0
  )
) ENGINE=InnoDB;

CREATE TABLE inventory_movements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  movement_type ENUM(
    'purchase', 'sale', 'internal_consumption', 'damaged',
    'customer_return', 'supplier_return', 'stock_count'
  ) NOT NULL,
  quantity_delta DECIMAL(14,3) NOT NULL,
  purchase_line_id BIGINT UNSIGNED NULL,
  invoice_line_id BIGINT UNSIGNED NULL,
  operation_line_id BIGINT UNSIGNED NULL,
  stock_count_line_id BIGINT UNSIGNED NULL,
  return_line_id BIGINT UNSIGNED NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_movements_purchase_line (purchase_line_id),
  UNIQUE KEY uq_movements_invoice_line (invoice_line_id),
  UNIQUE KEY uq_movements_operation_line (operation_line_id),
  UNIQUE KEY uq_movements_stock_count_line (stock_count_line_id),
  UNIQUE KEY uq_movements_return_line (return_line_id),
  KEY ix_inventory_movements_product_date (product_id, created_at),
  KEY ix_inventory_movements_type_date (movement_type, created_at),
  CONSTRAINT fk_inventory_movements_product
    FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_inventory_movements_purchase_line
    FOREIGN KEY (purchase_line_id) REFERENCES purchase_lines (id),
  CONSTRAINT fk_inventory_movements_invoice_line
    FOREIGN KEY (invoice_line_id) REFERENCES invoice_lines (id),
  CONSTRAINT fk_inventory_movements_operation_line
    FOREIGN KEY (operation_line_id) REFERENCES inventory_operation_lines (id),
  CONSTRAINT fk_inventory_movements_stock_count_line
    FOREIGN KEY (stock_count_line_id) REFERENCES stock_count_lines (id),
  CONSTRAINT fk_inventory_movements_return_line
    FOREIGN KEY (return_line_id) REFERENCES return_lines (id),
  CONSTRAINT fk_inventory_movements_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT chk_inventory_movements_one_source CHECK (
    (movement_type = 'purchase' AND purchase_line_id IS NOT NULL
      AND invoice_line_id IS NULL AND operation_line_id IS NULL
      AND stock_count_line_id IS NULL AND return_line_id IS NULL)
    OR
    (movement_type = 'sale' AND invoice_line_id IS NOT NULL
      AND purchase_line_id IS NULL AND operation_line_id IS NULL
      AND stock_count_line_id IS NULL AND return_line_id IS NULL)
    OR
    (movement_type IN ('internal_consumption', 'damaged')
      AND operation_line_id IS NOT NULL AND purchase_line_id IS NULL
      AND invoice_line_id IS NULL AND stock_count_line_id IS NULL
      AND return_line_id IS NULL)
    OR
    (movement_type = 'stock_count' AND stock_count_line_id IS NOT NULL
      AND purchase_line_id IS NULL AND invoice_line_id IS NULL
      AND operation_line_id IS NULL AND return_line_id IS NULL)
    OR
    (movement_type IN ('customer_return', 'supplier_return')
      AND return_line_id IS NOT NULL AND purchase_line_id IS NULL
      AND invoice_line_id IS NULL AND operation_line_id IS NULL
      AND stock_count_line_id IS NULL)
  ),
  CONSTRAINT chk_inventory_movements_sign CHECK (
    (movement_type IN ('purchase', 'customer_return')
      AND quantity_delta > 0)
    OR
    (movement_type IN (
      'sale', 'internal_consumption', 'damaged', 'supplier_return'
    ) AND quantity_delta < 0)
    OR
    (movement_type = 'stock_count' AND quantity_delta <> 0)
  )
) ENGINE=InnoDB;

CREATE TABLE expense_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_expense_categories_name (name)
) ENGINE=InnoDB;

CREATE TABLE expenses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  category_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(14,2) NOT NULL,
  expense_date DATETIME NOT NULL,
  description VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_expenses_category_date (category_id, expense_date),
  KEY ix_expenses_date (expense_date),
  CONSTRAINT fk_expenses_category
    FOREIGN KEY (category_id) REFERENCES expense_categories (id),
  CONSTRAINT fk_expenses_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT chk_expenses_amount CHECK (amount >= 0)
) ENGINE=InnoDB;

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id BIGINT UNSIGNED NULL,
  details JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_audit_logs_user_date (user_id, created_at),
  KEY ix_audit_logs_entity (entity_type, entity_id, created_at),
  CONSTRAINT fk_audit_logs_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

DELIMITER $$

CREATE TRIGGER trg_products_create_stock
AFTER INSERT ON products
FOR EACH ROW
BEGIN
  INSERT INTO product_stock (product_id, quantity_on_hand)
  VALUES (NEW.id, 0);
END$$

CREATE TRIGGER trg_invoice_lines_before_insert
BEFORE INSERT ON invoice_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  DECLARE v_invoice_customer BIGINT UNSIGNED;
  DECLARE v_parent_invoice BIGINT UNSIGNED;
  DECLARE v_parent_type VARCHAR(24);

  SELECT status, customer_id INTO v_status, v_invoice_customer
  FROM invoices WHERE id = NEW.invoice_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Invoice lines can only be added to draft invoices';
  END IF;
  IF NEW.line_type = 'subscription_plan' AND v_invoice_customer IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A subscription invoice requires a customer';
  END IF;

  IF NEW.subscription_parent_line_id IS NOT NULL THEN
    SELECT invoice_id, line_type
      INTO v_parent_invoice, v_parent_type
    FROM invoice_lines WHERE id = NEW.subscription_parent_line_id;
    IF v_parent_invoice <> NEW.invoice_id OR v_parent_type <> 'subscription_plan' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A subscription service must reference a plan line on the same invoice';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_invoice_lines_before_update
BEFORE UPDATE ON invoice_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  DECLARE v_invoice_customer BIGINT UNSIGNED;
  DECLARE v_parent_invoice BIGINT UNSIGNED;
  DECLARE v_parent_type VARCHAR(24);

  IF NEW.invoice_id <> OLD.invoice_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'An invoice line cannot be moved to another invoice';
  END IF;

  SELECT status, customer_id INTO v_status, v_invoice_customer
  FROM invoices WHERE id = OLD.invoice_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft invoice lines can be changed';
  END IF;
  IF NEW.line_type = 'subscription_plan' AND v_invoice_customer IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A subscription invoice requires a customer';
  END IF;

  IF OLD.line_type = 'subscription_plan'
    AND NEW.line_type <> 'subscription_plan'
    AND EXISTS (
      SELECT 1 FROM invoice_lines
      WHERE subscription_parent_line_id = OLD.id
    ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A plan line with attached services cannot change type';
  END IF;

  IF NEW.subscription_parent_line_id IS NOT NULL THEN
    SELECT invoice_id, line_type
      INTO v_parent_invoice, v_parent_type
    FROM invoice_lines WHERE id = NEW.subscription_parent_line_id;
    IF v_parent_invoice <> NEW.invoice_id OR v_parent_type <> 'subscription_plan' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A subscription service must reference a plan line on the same invoice';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_invoice_lines_before_delete
BEFORE DELETE ON invoice_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  SELECT status INTO v_status
  FROM invoices WHERE id = OLD.invoice_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft invoice lines can be deleted';
  END IF;
END$$

CREATE TRIGGER trg_invoice_lines_after_insert
AFTER INSERT ON invoice_lines
FOR EACH ROW
BEGIN
  UPDATE invoices
  SET total_amount = (
    SELECT COALESCE(SUM(line_total), 0)
    FROM invoice_lines WHERE invoice_id = NEW.invoice_id
  )
  WHERE id = NEW.invoice_id;
END$$

CREATE TRIGGER trg_invoice_lines_after_update
AFTER UPDATE ON invoice_lines
FOR EACH ROW
BEGIN
  UPDATE invoices
  SET total_amount = (
    SELECT COALESCE(SUM(line_total), 0)
    FROM invoice_lines WHERE invoice_id = NEW.invoice_id
  )
  WHERE id = NEW.invoice_id;
END$$

CREATE TRIGGER trg_invoice_lines_after_delete
AFTER DELETE ON invoice_lines
FOR EACH ROW
BEGIN
  UPDATE invoices
  SET total_amount = (
    SELECT COALESCE(SUM(line_total), 0)
    FROM invoice_lines WHERE invoice_id = OLD.invoice_id
  )
  WHERE id = OLD.invoice_id;
END$$

CREATE TRIGGER trg_invoices_before_update
BEFORE UPDATE ON invoices
FOR EACH ROW
BEGIN
  DECLARE v_expected_total DECIMAL(14,2);
  DECLARE v_confirmed_count INT;
  DECLARE v_line_count INT;

  SELECT COALESCE(SUM(line_total), 0) INTO v_expected_total
  FROM invoice_lines WHERE invoice_id = OLD.id;
  IF NEW.total_amount <> v_expected_total THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Invoice total must equal the sum of its lines';
  END IF;

  IF OLD.status IN ('paid', 'cancelled') THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A paid or cancelled invoice is immutable';
  END IF;

  IF (OLD.status = 'draft'
      AND NEW.status NOT IN ('draft', 'awaiting_payment', 'cancelled'))
    OR (OLD.status = 'awaiting_payment'
      AND NEW.status NOT IN ('awaiting_payment', 'paid', 'cancelled')) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Invalid invoice status transition';
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'awaiting_payment' THEN
    SELECT COUNT(*) INTO v_line_count
    FROM invoice_lines WHERE invoice_id = OLD.id;
    IF v_line_count = 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An invoice needs at least one line before payment';
    END IF;
  END IF;

  IF NEW.status = 'paid' AND OLD.status <> 'paid' THEN
    SELECT COUNT(*) INTO v_confirmed_count
    FROM payments
    WHERE invoice_id = OLD.id AND status = 'confirmed';
    IF v_confirmed_count <> 1 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An invoice requires one confirmed payment before being marked paid';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_invoices_after_paid
AFTER UPDATE ON invoices
FOR EACH ROW
BEGIN
  DECLARE v_confirmed_by BIGINT UNSIGNED;

  IF OLD.status <> 'paid' AND NEW.status = 'paid' THEN
    SELECT confirmed_by INTO v_confirmed_by
    FROM payments
    WHERE invoice_id = NEW.id AND status = 'confirmed';

    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta,
      invoice_line_id, created_by
    )
    SELECT il.product_id, 'sale', -il.quantity, il.id, v_confirmed_by
    FROM invoice_lines AS il
    WHERE il.invoice_id = NEW.id AND il.line_type = 'product';
  END IF;
END$$

CREATE TRIGGER trg_payments_before_insert
BEFORE INSERT ON payments
FOR EACH ROW
BEGIN
  DECLARE v_invoice_status VARCHAR(24);
  DECLARE v_invoice_total DECIMAL(14,2);
  DECLARE v_method_active BOOLEAN;

  SELECT is_active INTO v_method_active
  FROM payment_methods WHERE id = NEW.payment_method_id;
  IF NOT v_method_active THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The payment method must be configured and active';
  END IF;

  SELECT status, total_amount
    INTO v_invoice_status, v_invoice_total
  FROM invoices WHERE id = NEW.invoice_id;
  IF v_invoice_status <> 'awaiting_payment' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A payment can only be recorded for an awaiting-payment invoice';
  END IF;

  IF NEW.status = 'confirmed' THEN
    IF NEW.amount <> v_invoice_total THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Confirmed payment must match the total of an awaiting-payment invoice';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_payments_after_insert
AFTER INSERT ON payments
FOR EACH ROW
BEGIN
  IF NEW.status = 'confirmed' THEN
    UPDATE invoices
    SET status = 'paid', paid_at = NEW.confirmed_at
    WHERE id = NEW.invoice_id;
  END IF;
END$$

CREATE TRIGGER trg_payments_before_update
BEFORE UPDATE ON payments
FOR EACH ROW
BEGIN
  DECLARE v_invoice_status VARCHAR(24);
  DECLARE v_invoice_total DECIMAL(14,2);
  DECLARE v_method_active BOOLEAN;

  IF NEW.invoice_id <> OLD.invoice_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A payment cannot be moved to another invoice';
  END IF;

  IF OLD.status = 'confirmed' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A confirmed payment is immutable';
  END IF;

  SELECT status, total_amount
    INTO v_invoice_status, v_invoice_total
  FROM invoices WHERE id = NEW.invoice_id;
  IF v_invoice_status <> 'awaiting_payment' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A payment can only be recorded for an awaiting-payment invoice';
  END IF;

  IF NEW.status = 'confirmed' THEN
    SELECT is_active INTO v_method_active
    FROM payment_methods WHERE id = NEW.payment_method_id;
    IF NOT v_method_active THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The payment method must be configured and active';
    END IF;
    IF NEW.amount <> v_invoice_total THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Confirmed payment must match the total of an awaiting-payment invoice';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_payments_after_update
AFTER UPDATE ON payments
FOR EACH ROW
BEGIN
  IF OLD.status <> 'confirmed' AND NEW.status = 'confirmed' THEN
    UPDATE invoices
    SET status = 'paid', paid_at = NEW.confirmed_at
    WHERE id = NEW.invoice_id;
  END IF;
END$$

CREATE TRIGGER trg_subscriptions_before_insert
BEFORE INSERT ON subscriptions
FOR EACH ROW
BEGIN
  DECLARE v_invoice_status VARCHAR(24);
  DECLARE v_invoice_customer BIGINT UNSIGNED;
  DECLARE v_line_type VARCHAR(24);
  DECLARE v_line_plan BIGINT UNSIGNED;
  DECLARE v_card_count SMALLINT UNSIGNED;
  DECLARE v_renewal_id BIGINT UNSIGNED;

  SELECT i.status, i.customer_id, il.line_type, il.plan_id,
         il.subscription_card_count, il.renewal_of_subscription_id
    INTO v_invoice_status, v_invoice_customer, v_line_type, v_line_plan,
         v_card_count, v_renewal_id
  FROM invoice_lines il
  JOIN invoices i ON i.id = il.invoice_id
  WHERE il.id = NEW.invoice_line_id;

  IF NEW.status <> 'active'
    OR v_invoice_status <> 'paid'
    OR NOT (v_invoice_customer <=> NEW.customer_id)
    OR v_line_type <> 'subscription_plan'
    OR v_line_plan <> NEW.plan_id
    OR v_card_count <> NEW.card_count
    OR NOT (v_renewal_id <=> NEW.renewal_of_id) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A subscription must match a paid subscription-plan invoice line';
  END IF;
END$$

CREATE TRIGGER trg_subscriptions_before_update
BEFORE UPDATE ON subscriptions
FOR EACH ROW
BEGIN
  IF NEW.customer_id <> OLD.customer_id
    OR NEW.plan_id <> OLD.plan_id
    OR NEW.invoice_line_id <> OLD.invoice_line_id
    OR NOT (NEW.renewal_of_id <=> OLD.renewal_of_id)
    OR NEW.card_count <> OLD.card_count
    OR NEW.starts_at <> OLD.starts_at
    OR NEW.ends_at <> OLD.ends_at THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Subscription purchase details are immutable';
  END IF;

  IF OLD.status IN ('expired', 'cancelled') AND NEW.status <> OLD.status THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'An expired or cancelled subscription cannot be reactivated';
  END IF;
END$$

CREATE TRIGGER trg_subscription_cards_before_insert
BEFORE INSERT ON subscription_cards
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  DECLARE v_card_count SMALLINT UNSIGNED;
  DECLARE v_issued_count INT;

  SELECT status, card_count INTO v_status, v_card_count
  FROM subscriptions WHERE id = NEW.subscription_id FOR UPDATE;
  SELECT COUNT(*) INTO v_issued_count
  FROM subscription_cards WHERE subscription_id = NEW.subscription_id;
  IF v_status <> 'active' OR v_issued_count >= v_card_count THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Cards can only be issued up to the paid subscription card count';
  END IF;
END$$

CREATE TRIGGER trg_subscription_services_before_insert
BEFORE INSERT ON subscription_services
FOR EACH ROW
BEGIN
  DECLARE v_invoice_status VARCHAR(24);
  DECLARE v_line_type VARCHAR(24);
  DECLARE v_line_service BIGINT UNSIGNED;
  DECLARE v_parent_line BIGINT UNSIGNED;
  DECLARE v_subscription_line BIGINT UNSIGNED;
  DECLARE v_line_quantity DECIMAL(14,3);
  DECLARE v_line_unit_price DECIMAL(14,2);

  SELECT i.status, il.line_type, il.service_id,
         il.subscription_parent_line_id, s.invoice_line_id,
         il.quantity, il.unit_price
    INTO v_invoice_status, v_line_type, v_line_service,
         v_parent_line, v_subscription_line,
         v_line_quantity, v_line_unit_price
  FROM invoice_lines il
  JOIN invoices i ON i.id = il.invoice_id
  JOIN subscriptions s ON s.id = NEW.subscription_id
  WHERE il.id = NEW.invoice_line_id;

  IF v_invoice_status <> 'paid'
    OR v_line_type <> 'service'
    OR v_line_service <> NEW.service_id
    OR NOT (v_parent_line <=> v_subscription_line)
    OR v_line_quantity <> NEW.quantity
    OR v_line_unit_price <> NEW.unit_price_snapshot THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'An activated subscription service must match a paid service line on that subscription';
  END IF;
END$$

CREATE TRIGGER trg_purchases_before_update
BEFORE UPDATE ON purchases
FOR EACH ROW
BEGIN
  DECLARE v_expected_total DECIMAL(14,2);
  DECLARE v_line_count INT;

  IF OLD.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A received or cancelled purchase is immutable';
  END IF;

  SELECT COALESCE(SUM(line_total), 0) INTO v_expected_total
  FROM purchase_lines WHERE purchase_id = OLD.id;
  IF NEW.total_cost <> v_expected_total THEN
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

CREATE TRIGGER trg_purchases_after_received
AFTER UPDATE ON purchases
FOR EACH ROW
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'received' THEN
    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta,
      purchase_line_id, created_by
    )
    SELECT pl.product_id, 'purchase', pl.quantity, pl.id, NEW.received_by
    FROM purchase_lines AS pl
    WHERE pl.purchase_id = NEW.id;
  END IF;
END$$

CREATE TRIGGER trg_purchase_lines_before_insert
BEFORE INSERT ON purchase_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  SELECT status INTO v_status FROM purchases WHERE id = NEW.purchase_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Purchase lines can only be added to draft purchases';
  END IF;
END$$

CREATE TRIGGER trg_purchase_lines_before_update
BEFORE UPDATE ON purchase_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  IF NEW.purchase_id <> OLD.purchase_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A purchase line cannot be moved to another purchase';
  END IF;
  SELECT status INTO v_status FROM purchases WHERE id = OLD.purchase_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft purchase lines can be changed';
  END IF;
END$$

CREATE TRIGGER trg_purchase_lines_before_delete
BEFORE DELETE ON purchase_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  SELECT status INTO v_status FROM purchases WHERE id = OLD.purchase_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft purchase lines can be deleted';
  END IF;
END$$

CREATE TRIGGER trg_purchase_lines_after_insert
AFTER INSERT ON purchase_lines
FOR EACH ROW
BEGIN
  UPDATE purchases
  SET total_cost = (
    SELECT COALESCE(SUM(line_total), 0)
    FROM purchase_lines WHERE purchase_id = NEW.purchase_id
  )
  WHERE id = NEW.purchase_id;
END$$

CREATE TRIGGER trg_purchase_lines_after_update
AFTER UPDATE ON purchase_lines
FOR EACH ROW
BEGIN
  UPDATE purchases
  SET total_cost = (
    SELECT COALESCE(SUM(line_total), 0)
    FROM purchase_lines WHERE purchase_id = NEW.purchase_id
  )
  WHERE id = NEW.purchase_id;
END$$

CREATE TRIGGER trg_purchase_lines_after_delete
AFTER DELETE ON purchase_lines
FOR EACH ROW
BEGIN
  UPDATE purchases
  SET total_cost = (
    SELECT COALESCE(SUM(line_total), 0)
    FROM purchase_lines WHERE purchase_id = OLD.purchase_id
  )
  WHERE id = OLD.purchase_id;
END$$

CREATE TRIGGER trg_inventory_operations_before_update
BEFORE UPDATE ON inventory_operations
FOR EACH ROW
BEGIN
  DECLARE v_line_count INT;

  IF OLD.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A posted or cancelled inventory operation is immutable';
  END IF;
  IF NEW.status = 'posted' THEN
    SELECT COUNT(*) INTO v_line_count
    FROM inventory_operation_lines WHERE operation_id = OLD.id;
    IF v_line_count = 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An inventory operation needs lines before posting';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_inventory_operations_after_post
AFTER UPDATE ON inventory_operations
FOR EACH ROW
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'posted' THEN
    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta,
      operation_line_id, created_by
    )
    SELECT ol.product_id, op.operation_type, -ol.quantity, ol.id, NEW.posted_by
    FROM inventory_operation_lines AS ol
    WHERE ol.operation_id = NEW.id;
  END IF;
END$$

CREATE TRIGGER trg_inventory_operation_lines_before_insert
BEFORE INSERT ON inventory_operation_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  SELECT status INTO v_status
  FROM inventory_operations WHERE id = NEW.operation_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Inventory operation lines can only be added to drafts';
  END IF;
END$$

CREATE TRIGGER trg_inventory_operation_lines_before_update
BEFORE UPDATE ON inventory_operation_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  IF NEW.operation_id <> OLD.operation_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'An inventory operation line cannot be moved';
  END IF;
  SELECT status INTO v_status
  FROM inventory_operations WHERE id = OLD.operation_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft inventory operation lines can be changed';
  END IF;
END$$

CREATE TRIGGER trg_inventory_operation_lines_before_delete
BEFORE DELETE ON inventory_operation_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  SELECT status INTO v_status
  FROM inventory_operations WHERE id = OLD.operation_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft inventory operation lines can be deleted';
  END IF;
END$$

CREATE TRIGGER trg_stock_counts_before_update
BEFORE UPDATE ON stock_counts
FOR EACH ROW
BEGIN
  DECLARE v_line_count INT;

  IF OLD.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A posted or cancelled stock count is immutable';
  END IF;
  IF NEW.status = 'posted' THEN
    SELECT COUNT(*) INTO v_line_count
    FROM stock_count_lines WHERE stock_count_id = OLD.id;
    IF v_line_count = 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A stock count needs lines before posting';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_stock_counts_after_post
AFTER UPDATE ON stock_counts
FOR EACH ROW
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'posted' THEN
    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta,
      stock_count_line_id, created_by
    )
    SELECT scl.product_id, 'stock_count', scl.adjustment_quantity,
           scl.id, NEW.posted_by
    FROM stock_count_lines AS scl
    WHERE scl.stock_count_id = NEW.id
      AND scl.adjustment_quantity <> 0;
  END IF;
END$$

CREATE TRIGGER trg_stock_count_lines_before_insert
BEFORE INSERT ON stock_count_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  SELECT status INTO v_status
  FROM stock_counts WHERE id = NEW.stock_count_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Stock count lines can only be added to drafts';
  END IF;
END$$

CREATE TRIGGER trg_stock_count_lines_before_update
BEFORE UPDATE ON stock_count_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  IF NEW.stock_count_id <> OLD.stock_count_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A stock count line cannot be moved';
  END IF;
  SELECT status INTO v_status
  FROM stock_counts WHERE id = OLD.stock_count_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft stock count lines can be changed';
  END IF;
END$$

CREATE TRIGGER trg_stock_count_lines_before_delete
BEFORE DELETE ON stock_count_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  SELECT status INTO v_status
  FROM stock_counts WHERE id = OLD.stock_count_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft stock count lines can be deleted';
  END IF;
END$$

CREATE TRIGGER trg_return_documents_before_update
BEFORE UPDATE ON return_documents
FOR EACH ROW
BEGIN
  DECLARE v_line_count INT;

  IF OLD.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A posted or cancelled return document is immutable';
  END IF;
  IF NEW.status = 'posted' THEN
    SELECT COUNT(*) INTO v_line_count
    FROM return_lines WHERE return_document_id = OLD.id;
    IF v_line_count = 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A return document needs lines before posting';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_return_documents_after_post
AFTER UPDATE ON return_documents
FOR EACH ROW
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'posted' THEN
    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta,
      return_line_id, created_by
    )
    SELECT rl.product_id,
           CASE rd.return_type
             WHEN 'customer' THEN 'customer_return'
             ELSE 'supplier_return'
           END,
           CASE rd.return_type
             WHEN 'customer' THEN rl.quantity
             ELSE -rl.quantity
           END,
           rl.id, NEW.posted_by
    FROM return_lines AS rl
    WHERE rl.return_document_id = NEW.id;
  END IF;
END$$

CREATE TRIGGER trg_return_lines_before_insert
BEFORE INSERT ON return_lines
FOR EACH ROW
BEGIN
  DECLARE v_return_type VARCHAR(20);
  DECLARE v_return_status VARCHAR(20);
  DECLARE v_return_invoice BIGINT UNSIGNED;
  DECLARE v_return_purchase BIGINT UNSIGNED;
  DECLARE v_source_product BIGINT UNSIGNED;
  DECLARE v_source_type VARCHAR(24);
  DECLARE v_source_invoice BIGINT UNSIGNED;
  DECLARE v_source_purchase_status VARCHAR(24);

  SELECT return_type, status, invoice_id, purchase_id
    INTO v_return_type, v_return_status, v_return_invoice, v_return_purchase
  FROM return_documents WHERE id = NEW.return_document_id;
  IF v_return_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Return lines can only be added to draft return documents';
  END IF;

  IF NEW.invoice_line_id IS NOT NULL THEN
    SELECT product_id, line_type, invoice_id
      INTO v_source_product, v_source_type, v_source_invoice
    FROM invoice_lines WHERE id = NEW.invoice_line_id;
    IF v_return_type <> 'customer' OR v_source_type <> 'product'
      OR v_source_product <> NEW.product_id
      OR v_source_invoice <> v_return_invoice
      OR NOT EXISTS (
        SELECT 1 FROM invoices
        WHERE id = v_source_invoice AND status = 'paid'
      ) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Customer return line must match a product on its original invoice';
    END IF;
  ELSE
    SELECT pl.product_id, p.status
      INTO v_source_product, v_source_purchase_status
    FROM purchase_lines pl
    JOIN purchases p ON p.id = pl.purchase_id
    WHERE pl.id = NEW.purchase_line_id;
    IF v_return_type <> 'supplier' OR v_source_product <> NEW.product_id
      OR NOT EXISTS (
        SELECT 1 FROM purchase_lines
        WHERE id = NEW.purchase_line_id AND purchase_id = v_return_purchase
      )
      OR v_source_purchase_status <> 'received' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Supplier return line must match a product on its original purchase';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_return_lines_before_update
BEFORE UPDATE ON return_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  IF NEW.return_document_id <> OLD.return_document_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A return line cannot be moved to another document';
  END IF;
  SELECT status INTO v_status
  FROM return_documents WHERE id = OLD.return_document_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft return lines can be changed';
  END IF;
END$$

CREATE TRIGGER trg_return_lines_before_delete
BEFORE DELETE ON return_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  SELECT status INTO v_status
  FROM return_documents WHERE id = OLD.return_document_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft return lines can be deleted';
  END IF;
END$$

CREATE TRIGGER trg_inventory_movements_before_insert
BEFORE INSERT ON inventory_movements
FOR EACH ROW
BEGIN
  DECLARE v_source_product BIGINT UNSIGNED;
  DECLARE v_source_status VARCHAR(24);
  DECLARE v_source_type VARCHAR(24);
  DECLARE v_source_quantity DECIMAL(14,3);
  DECLARE v_source_operation VARCHAR(32);
  DECLARE v_source_return_type VARCHAR(20);
  DECLARE v_return_invoice_line BIGINT UNSIGNED;
  DECLARE v_return_purchase_line BIGINT UNSIGNED;
  DECLARE v_current_stock DECIMAL(14,3);
  DECLARE v_original_quantity DECIMAL(14,3);
  DECLARE v_already_returned DECIMAL(14,3);

  IF NEW.purchase_line_id IS NOT NULL THEN
    SELECT pl.product_id, p.status, pl.quantity
      INTO v_source_product, v_source_status, v_source_quantity
    FROM purchase_lines pl
    JOIN purchases p ON p.id = pl.purchase_id
    WHERE pl.id = NEW.purchase_line_id;
    IF v_source_status <> 'received' OR v_source_product <> NEW.product_id
      OR NEW.movement_type <> 'purchase'
      OR NEW.quantity_delta <> v_source_quantity THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Purchase movement must match one received purchase line';
    END IF;

  ELSEIF NEW.invoice_line_id IS NOT NULL THEN
    SELECT il.product_id, i.status, il.line_type, il.quantity
      INTO v_source_product, v_source_status, v_source_type, v_source_quantity
    FROM invoice_lines il
    JOIN invoices i ON i.id = il.invoice_id
    WHERE il.id = NEW.invoice_line_id;
    IF v_source_status <> 'paid' OR v_source_type <> 'product'
      OR v_source_product <> NEW.product_id
      OR NEW.movement_type <> 'sale'
      OR NEW.quantity_delta <> -v_source_quantity THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Sale movement must match one product line on a paid invoice';
    END IF;

  ELSEIF NEW.operation_line_id IS NOT NULL THEN
    SELECT ol.product_id, op.status, op.operation_type, ol.quantity
      INTO v_source_product, v_source_status, v_source_operation,
           v_source_quantity
    FROM inventory_operation_lines ol
    JOIN inventory_operations op ON op.id = ol.operation_id
    WHERE ol.id = NEW.operation_line_id;
    IF v_source_status <> 'posted' OR v_source_product <> NEW.product_id
      OR NEW.quantity_delta <> -v_source_quantity
      OR (v_source_operation = 'internal_consumption'
        AND NEW.movement_type <> 'internal_consumption')
      OR (v_source_operation = 'damaged'
        AND NEW.movement_type <> 'damaged') THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Inventory operation movement must match its posted source line';
    END IF;

  ELSEIF NEW.stock_count_line_id IS NOT NULL THEN
    SELECT scl.product_id, sc.status, scl.adjustment_quantity
      INTO v_source_product, v_source_status, v_source_quantity
    FROM stock_count_lines scl
    JOIN stock_counts sc ON sc.id = scl.stock_count_id
    WHERE scl.id = NEW.stock_count_line_id;
    SELECT quantity_on_hand INTO v_current_stock
    FROM product_stock WHERE product_id = NEW.product_id FOR UPDATE;
    IF v_source_status <> 'posted' OR v_source_product <> NEW.product_id
      OR NEW.movement_type <> 'stock_count'
      OR NEW.quantity_delta <> v_source_quantity
      OR v_current_stock <> (
        SELECT expected_quantity FROM stock_count_lines
        WHERE id = NEW.stock_count_line_id
      ) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Stock count movement is stale or does not match its posted count line';
    END IF;

  ELSEIF NEW.return_line_id IS NOT NULL THEN
    SELECT rl.product_id, rl.quantity, rl.invoice_line_id,
           rl.purchase_line_id, rd.status, rd.return_type
      INTO v_source_product, v_source_quantity, v_return_invoice_line,
           v_return_purchase_line, v_source_status, v_source_return_type
    FROM return_lines rl
    JOIN return_documents rd ON rd.id = rl.return_document_id
    WHERE rl.id = NEW.return_line_id;
    IF v_source_status <> 'posted' OR v_source_product <> NEW.product_id
      OR (v_source_return_type = 'customer'
        AND (NEW.movement_type <> 'customer_return'
          OR NEW.quantity_delta <> v_source_quantity))
      OR (v_source_return_type = 'supplier'
        AND (NEW.movement_type <> 'supplier_return'
          OR NEW.quantity_delta <> -v_source_quantity)) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Return movement must match its posted return line';
    END IF;

    IF v_return_invoice_line IS NOT NULL THEN
      SELECT quantity INTO v_original_quantity
      FROM invoice_lines WHERE id = v_return_invoice_line FOR UPDATE;
      SELECT COALESCE(SUM(rl.quantity), 0) INTO v_already_returned
      FROM return_lines rl
      JOIN return_documents rd ON rd.id = rl.return_document_id
      JOIN inventory_movements im ON im.return_line_id = rl.id
      WHERE rl.invoice_line_id = v_return_invoice_line;
    ELSE
      SELECT quantity INTO v_original_quantity
      FROM purchase_lines WHERE id = v_return_purchase_line FOR UPDATE;
      SELECT COALESCE(SUM(rl.quantity), 0) INTO v_already_returned
      FROM return_lines rl
      JOIN return_documents rd ON rd.id = rl.return_document_id
      JOIN inventory_movements im ON im.return_line_id = rl.id
      WHERE rl.purchase_line_id = v_return_purchase_line;
    END IF;
    IF v_already_returned + v_source_quantity > v_original_quantity THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Cumulative returned quantity exceeds the original quantity';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_inventory_movements_after_insert
AFTER INSERT ON inventory_movements
FOR EACH ROW
BEGIN
  UPDATE product_stock
  SET quantity_on_hand = quantity_on_hand + NEW.quantity_delta
  WHERE product_id = NEW.product_id;
END$$

CREATE TRIGGER trg_inventory_movements_before_update
BEFORE UPDATE ON inventory_movements
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Inventory movements are immutable; use a correcting operation';
END$$

CREATE TRIGGER trg_inventory_movements_before_delete
BEFORE DELETE ON inventory_movements
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Inventory movements are immutable; use a correcting operation';
END$$

DELIMITER ;
