-- =====================================================================
-- Madar Tech POS: database schema (MySQL 8.0.16 or later)
--
-- WARNING: the first statement drops the madar_pos database, so every
-- import starts clean. Never run this file on a database holding real data.
--
-- Permissions (who may cancel an invoice, give a discount, ...) are checked
-- in PHP. The triggers below only keep the data consistent: totals, stock,
-- invoice types and allowed status changes.
-- =====================================================================

DROP DATABASE IF EXISTS madar_pos;

CREATE DATABASE madar_pos
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE madar_pos;
SET NAMES utf8mb4;

-- ---------------------------------------------------------------------
-- Users, roles and permissions. One role per user.
-- ---------------------------------------------------------------------

CREATE TABLE roles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  label VARCHAR(80) NOT NULL,
  description VARCHAR(255) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_code (code)
) ENGINE=InnoDB;

CREATE TABLE permissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(100) NOT NULL,
  description VARCHAR(255) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_code (code)
) ENGINE=InnoDB;

CREATE TABLE role_permissions (
  role_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  KEY ix_role_permissions_permission (permission_id),
  CONSTRAINT fk_role_permissions_role
    FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_role_permissions_permission
    FOREIGN KEY (permission_id) REFERENCES permissions (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Users are deactivated (is_active = FALSE), never deleted: invoices,
-- payments and movements keep pointing at the person who made them.
CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  role_id BIGINT UNSIGNED NOT NULL,
  username VARCHAR(100) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  KEY ix_users_role (role_id),
  CONSTRAINT fk_users_role
    FOREIGN KEY (role_id) REFERENCES roles (id)
) ENGINE=InnoDB;

-- Business name, address, receipt note... (key/value).
-- Plan prices live in subscription_plans, payment accounts in payment_methods.
CREATE TABLE settings (
  setting_key VARCHAR(80) NOT NULL,
  setting_value TEXT NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_key),
  CONSTRAINT fk_settings_updated_by
    FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Customers. The phone is required, unique, and stored as 05XXXXXXXX:
-- trg_customers_before_insert/update turn +970 / +972 / 00970 / 00972
-- numbers into that local form before the CHECK runs.
-- ---------------------------------------------------------------------

CREATE TABLE customers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  email VARCHAR(254) NULL,
  member_no INT UNSIGNED NULL,
  joined_on DATE NOT NULL DEFAULT (CURRENT_DATE),
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_customers_phone (phone),
  UNIQUE KEY uq_customers_member_no (member_no),
  KEY ix_customers_name (full_name),
  CONSTRAINT fk_customers_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT chk_customers_phone CHECK (phone REGEXP '^05[0-9]{8}$'),
  CONSTRAINT chk_customers_name CHECK (TRIM(full_name) <> '')
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Catalog and stock
-- ---------------------------------------------------------------------

CREATE TABLE product_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_product_categories_code (code),
  UNIQUE KEY uq_product_categories_name (name)
) ENGINE=InnoDB;

-- Three kinds of product, set by two flags:
--   ready-made item (chips, chocolate): is_sellable = TRUE,  deduct_on_sale = TRUE
--     -> one piece leaves the stock with every sale.
--   drink (tea, coffee):                is_sellable = TRUE,  deduct_on_sale = FALSE
--     -> sold on the cashier, holds no stock of its own.
--   drink supply (coffee beans, cups):  is_sellable = FALSE, deduct_on_sale = FALSE
--     -> leaves the stock through "internal consumption" operations.
-- image_path is relative to the project root, not URL-encoded,
-- e.g. assets/images/Products/doritos 1.jpeg
CREATE TABLE products (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  category_id BIGINT UNSIGNED NULL,
  sku VARCHAR(80) NOT NULL,
  name VARCHAR(150) NOT NULL,
  search_alias VARCHAR(150) NULL,
  unit_name VARCHAR(40) NOT NULL DEFAULT 'حبة',
  selling_price DECIMAL(10,2) NULL,
  image_path VARCHAR(255) NULL,
  reorder_level DECIMAL(14,3) NOT NULL DEFAULT 10,
  is_sellable BOOLEAN NOT NULL DEFAULT TRUE,
  deduct_on_sale BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_products_sku (sku),
  KEY ix_products_category (category_id),
  KEY ix_products_name (name),
  CONSTRAINT fk_products_category
    FOREIGN KEY (category_id) REFERENCES product_categories (id)
    ON DELETE SET NULL,
  CONSTRAINT chk_products_selling_price
    CHECK (selling_price IS NULL OR selling_price >= 0),
  CONSTRAINT chk_products_sellable_has_price
    CHECK (is_sellable = FALSE OR selling_price IS NOT NULL),
  CONSTRAINT chk_products_deduct_needs_sellable
    CHECK (deduct_on_sale = FALSE OR is_sellable = TRUE),
  CONSTRAINT chk_products_reorder_level
    CHECK (reorder_level >= 0)
) ENGINE=InnoDB;

-- One row per product, created by trg_products_create_stock and changed
-- only by inventory_movements. It can never go below zero.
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

-- Daily 17, weekly 120, monthly 400. A plan of N days ends on
-- starts_on + N - 1 (the last day is included), as on the screens.
CREATE TABLE subscription_plans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  duration_days SMALLINT UNSIGNED NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscription_plans_code (code),
  UNIQUE KEY uq_subscription_plans_name (name),
  CONSTRAINT chk_subscription_plans_duration CHECK (duration_days > 0),
  CONSTRAINT chk_subscription_plans_price CHECK (price >= 0)
) ENGINE=InnoDB;

CREATE TABLE suppliers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NULL,
  supplies VARCHAR(255) NULL,
  notes VARCHAR(255) NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_suppliers_name (name)
) ENGINE=InnoDB;

-- Cash, PalPay, Jawwal Pay, Bank of Palestine. Every method except cash
-- needs an account before it can be switched on.
CREATE TABLE payment_methods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  display_name VARCHAR(100) NOT NULL,
  account_identifier VARCHAR(150) NULL,
  account_holder VARCHAR(150) NULL,
  logo_path VARCHAR(255) NULL,
  sort_order SMALLINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_methods_code (code),
  CONSTRAINT chk_payment_methods_active_config CHECK (
    is_active = FALSE
    OR code = 'CASH'
    OR account_identifier IS NOT NULL
  )
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Invoices
--
-- A cafe invoice holds products only; a subscription invoice holds plans
-- only. Every invoice has a customer. Payment is always in full: one
-- confirmed payment equal to total_amount, no partial payment, no debt.
--
-- Status flow:  draft -> awaiting_payment -> paid
--               draft / awaiting_payment / paid -> cancelled
-- Cancelling a paid invoice puts its products back in stock and voids its
-- subscriptions and their cards (trg_invoices_after_update).
--
-- Discount: an amount in shekels typed on the invoice. It can be set only
-- while the invoice is a draft, and needs a reason and the user who gave it.
-- total_amount = subtotal_amount - discount_amount (computed column).
-- ---------------------------------------------------------------------

CREATE TABLE invoices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_no VARCHAR(40) NOT NULL,
  -- Made by the browser for each sale, so a retry never sells twice.
  request_key CHAR(36) NULL,
  invoice_type ENUM('cafe', 'subscription') NOT NULL,
  customer_id BIGINT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  status ENUM('draft', 'awaiting_payment', 'paid', 'cancelled')
    NOT NULL DEFAULT 'draft',
  subtotal_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  discount_reason VARCHAR(255) NULL,
  discount_by BIGINT UNSIGNED NULL,
  total_amount DECIMAL(12,2)
    GENERATED ALWAYS AS (subtotal_amount - discount_amount) STORED,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at DATETIME NULL,
  cancelled_at DATETIME NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancel_reason VARCHAR(255) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoices_invoice_no (invoice_no),
  UNIQUE KEY uq_invoices_request_key (request_key),
  KEY ix_invoices_customer_created (customer_id, created_at),
  KEY ix_invoices_status_created (status, created_at),
  KEY ix_invoices_type_created (invoice_type, created_at),
  KEY ix_invoices_created_by (created_by),
  KEY ix_invoices_discount_by (discount_by),
  KEY ix_invoices_cancelled_by (cancelled_by),
  CONSTRAINT fk_invoices_customer
    FOREIGN KEY (customer_id) REFERENCES customers (id),
  CONSTRAINT fk_invoices_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_invoices_discount_by
    FOREIGN KEY (discount_by) REFERENCES users (id),
  CONSTRAINT fk_invoices_cancelled_by
    FOREIGN KEY (cancelled_by) REFERENCES users (id),
  CONSTRAINT chk_invoices_subtotal CHECK (subtotal_amount >= 0),
  -- No negative discount, and never more than the invoice.
  CONSTRAINT chk_invoices_discount_range CHECK (
    discount_amount >= 0 AND discount_amount <= subtotal_amount
  ),
  -- A discount needs a reason and the user who gave it; no discount, neither.
  CONSTRAINT chk_invoices_discount_fields CHECK (
    (discount_amount = 0 AND discount_reason IS NULL AND discount_by IS NULL)
    OR
    (discount_amount > 0 AND discount_reason IS NOT NULL
      AND TRIM(discount_reason) <> '' AND discount_by IS NOT NULL)
  ),
  -- A cancelled invoice keeps paid_at if it had been paid.
  CONSTRAINT chk_invoices_paid_at CHECK (
    (status IN ('draft', 'awaiting_payment') AND paid_at IS NULL)
    OR (status = 'paid' AND paid_at IS NOT NULL)
    OR status = 'cancelled'
  ),
  CONSTRAINT chk_invoices_cancellation CHECK (
    (status = 'cancelled' AND cancelled_at IS NOT NULL
      AND cancelled_by IS NOT NULL AND cancel_reason IS NOT NULL
      AND TRIM(cancel_reason) <> '')
    OR
    (status <> 'cancelled' AND cancelled_at IS NULL
      AND cancelled_by IS NULL AND cancel_reason IS NULL)
  )
) ENGINE=InnoDB;

-- A product line sells `quantity` pieces. A plan line sells `quantity`
-- subscription cards (a whole number) at unit_price each.
CREATE TABLE invoice_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_id BIGINT UNSIGNED NOT NULL,
  line_type ENUM('product', 'subscription_plan') NOT NULL,
  product_id BIGINT UNSIGNED NULL,
  plan_id BIGINT UNSIGNED NULL,
  item_name_snapshot VARCHAR(160) NOT NULL,
  quantity DECIMAL(10,3) NOT NULL,
  unit_price DECIMAL(10,2) NOT NULL,
  line_total DECIMAL(12,2)
    GENERATED ALWAYS AS (ROUND(quantity * unit_price, 2)) STORED,
  PRIMARY KEY (id),
  KEY ix_invoice_lines_invoice (invoice_id),
  KEY ix_invoice_lines_product (product_id),
  KEY ix_invoice_lines_plan (plan_id),
  CONSTRAINT fk_invoice_lines_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoices (id),
  CONSTRAINT fk_invoice_lines_product
    FOREIGN KEY (product_id) REFERENCES products (id),
  CONSTRAINT fk_invoice_lines_plan
    FOREIGN KEY (plan_id) REFERENCES subscription_plans (id),
  CONSTRAINT chk_invoice_lines_item_reference CHECK (
    (line_type = 'product' AND product_id IS NOT NULL AND plan_id IS NULL)
    OR
    (line_type = 'subscription_plan' AND plan_id IS NOT NULL
      AND product_id IS NULL AND quantity = FLOOR(quantity))
  ),
  CONSTRAINT chk_invoice_lines_values CHECK (
    quantity > 0 AND unit_price >= 0
  )
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Subscriptions and cards. No cancellation and no refund: the only way a
-- subscription ends early is when the admin cancels its (wrong) invoice,
-- which marks it and its cards 'voided'. Active / ending soon / ended is
-- worked out from the dates, as on the screens.
-- ---------------------------------------------------------------------

CREATE TABLE subscriptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
  invoice_line_id BIGINT UNSIGNED NOT NULL,
  renewal_of_id BIGINT UNSIGNED NULL,
  card_count SMALLINT UNSIGNED NOT NULL,
  services_note VARCHAR(255) NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status ENUM('valid', 'voided') NOT NULL DEFAULT 'valid',
  voided_at DATETIME NULL,
  voided_by BIGINT UNSIGNED NULL,
  void_reason VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscriptions_invoice_line (invoice_line_id),
  KEY ix_subscriptions_customer_end (customer_id, ends_on),
  KEY ix_subscriptions_end_status (ends_on, status),
  KEY ix_subscriptions_plan (plan_id),
  KEY ix_subscriptions_renewal (renewal_of_id),
  KEY ix_subscriptions_voided_by (voided_by),
  KEY ix_subscriptions_created_by (created_by),
  CONSTRAINT fk_subscriptions_customer
    FOREIGN KEY (customer_id) REFERENCES customers (id),
  CONSTRAINT fk_subscriptions_plan
    FOREIGN KEY (plan_id) REFERENCES subscription_plans (id),
  CONSTRAINT fk_subscriptions_invoice_line
    FOREIGN KEY (invoice_line_id) REFERENCES invoice_lines (id),
  CONSTRAINT fk_subscriptions_renewal
    FOREIGN KEY (renewal_of_id) REFERENCES subscriptions (id),
  CONSTRAINT fk_subscriptions_voided_by
    FOREIGN KEY (voided_by) REFERENCES users (id),
  CONSTRAINT fk_subscriptions_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT chk_subscriptions_card_count CHECK (card_count > 0),
  CONSTRAINT chk_subscriptions_dates CHECK (ends_on >= starts_on),
  CONSTRAINT chk_subscriptions_void_fields CHECK (
    (status = 'voided' AND voided_at IS NOT NULL AND voided_by IS NOT NULL
      AND void_reason IS NOT NULL)
    OR
    (status = 'valid' AND voided_at IS NULL AND voided_by IS NULL
      AND void_reason IS NULL)
  )
) ENGINE=InnoDB;

-- One row per printed card; a subscription has card_count cards, each with
-- its own internet sign-in.
--
-- internet_password is stored as PLAIN TEXT on purpose: it is printed on
-- the card handed to the customer, so it must be readable. It is the
-- internet (Wi-Fi) sign-in of the card, not a password for this system.
-- System passwords live in users.password_hash, hashed with password_hash().
CREATE TABLE subscription_cards (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  subscription_id BIGINT UNSIGNED NOT NULL,
  card_number VARCHAR(40) NOT NULL,
  -- Printed on the card in place of the customer's name, when it is given.
  holder_name VARCHAR(100) NULL,
  internet_username VARCHAR(100) NOT NULL,
  internet_password VARCHAR(100) NOT NULL,
  status ENUM('valid', 'voided') NOT NULL DEFAULT 'valid',
  voided_at DATETIME NULL,
  issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  print_count INT UNSIGNED NOT NULL DEFAULT 0,
  last_printed_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscription_cards_number (card_number),
  KEY ix_subscription_cards_subscription (subscription_id),
  KEY ix_subscription_cards_username (internet_username),
  CONSTRAINT fk_subscription_cards_subscription
    FOREIGN KEY (subscription_id) REFERENCES subscriptions (id),
  CONSTRAINT chk_subscription_cards_void_fields CHECK (
    (status = 'voided' AND voided_at IS NOT NULL)
    OR (status = 'valid' AND voided_at IS NULL)
  ),
  CONSTRAINT chk_subscription_cards_print CHECK (
    (print_count = 0 AND last_printed_at IS NULL)
    OR (print_count > 0 AND last_printed_at IS NOT NULL)
  ),
  CONSTRAINT chk_subscription_cards_internet CHECK (
    TRIM(internet_username) <> '' AND TRIM(internet_password) <> ''
  )
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Payments. A pending payment (e.g. a bank transfer not yet seen) can be
-- confirmed or rejected later. One confirmed payment per invoice, equal to
-- its total; confirming it marks the invoice paid.
-- ---------------------------------------------------------------------

CREATE TABLE payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  invoice_id BIGINT UNSIGNED NOT NULL,
  payment_method_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  status ENUM('pending', 'confirmed', 'rejected') NOT NULL DEFAULT 'pending',
  provider_reference VARCHAR(150) NULL,
  confirmed_invoice_id BIGINT UNSIGNED
    GENERATED ALWAYS AS (
      CASE WHEN status = 'confirmed' THEN invoice_id ELSE NULL END
    ) STORED,
  created_by BIGINT UNSIGNED NOT NULL,
  confirmed_by BIGINT UNSIGNED NULL,
  confirmed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payments_one_confirmation (confirmed_invoice_id),
  KEY ix_payments_invoice_created (invoice_id, created_at),
  KEY ix_payments_method_created (payment_method_id, created_at),
  KEY ix_payments_created_by (created_by),
  KEY ix_payments_confirmed_by (confirmed_by),
  CONSTRAINT fk_payments_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoices (id),
  CONSTRAINT fk_payments_method
    FOREIGN KEY (payment_method_id) REFERENCES payment_methods (id),
  CONSTRAINT fk_payments_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_payments_confirmed_by
    FOREIGN KEY (confirmed_by) REFERENCES users (id),
  CONSTRAINT chk_payments_amount CHECK (amount >= 0),
  CONSTRAINT chk_payments_confirmation_fields CHECK (
    (status = 'confirmed' AND confirmed_by IS NOT NULL
      AND confirmed_at IS NOT NULL)
    OR
    (status <> 'confirmed' AND confirmed_by IS NULL
      AND confirmed_at IS NULL)
  )
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Purchases from suppliers. Receiving a purchase adds its quantities to
-- the stock. payment_status is what Madar owes the supplier ("due" =
-- آجلة on the purchases screen); it can move from due to paid later, with
-- the date and the payment method. Cancelling a received purchase takes its
-- quantities out again, and is refused when the stock no longer holds them.
-- ---------------------------------------------------------------------

CREATE TABLE purchases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purchase_no VARCHAR(40) NOT NULL,
  -- Made by the browser for each purchase, so a retry never adds the stock twice.
  request_key CHAR(36) NULL,
  supplier_id BIGINT UNSIGNED NOT NULL,
  supplier_reference VARCHAR(80) NULL,
  purchase_date DATE NOT NULL,
  status ENUM('draft', 'received', 'cancelled') NOT NULL DEFAULT 'draft',
  payment_status ENUM('paid', 'due') NOT NULL DEFAULT 'paid',
  paid_on DATE NULL,
  payment_method_id BIGINT UNSIGNED NULL,
  paid_by BIGINT UNSIGNED NULL,
  notes VARCHAR(255) NULL,
  total_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NOT NULL,
  received_by BIGINT UNSIGNED NULL,
  received_at DATETIME NULL,
  cancelled_at DATETIME NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancel_reason VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_purchases_purchase_no (purchase_no),
  UNIQUE KEY uq_purchases_request_key (request_key),
  KEY ix_purchases_supplier_date (supplier_id, purchase_date),
  KEY ix_purchases_status_date (status, purchase_date),
  KEY ix_purchases_created_by (created_by),
  KEY ix_purchases_received_by (received_by),
  KEY ix_purchases_payment_method (payment_method_id),
  KEY ix_purchases_paid_by (paid_by),
  KEY ix_purchases_cancelled_by (cancelled_by),
  CONSTRAINT fk_purchases_supplier
    FOREIGN KEY (supplier_id) REFERENCES suppliers (id),
  CONSTRAINT fk_purchases_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_purchases_received_by
    FOREIGN KEY (received_by) REFERENCES users (id),
  CONSTRAINT fk_purchases_payment_method
    FOREIGN KEY (payment_method_id) REFERENCES payment_methods (id),
  CONSTRAINT fk_purchases_paid_by
    FOREIGN KEY (paid_by) REFERENCES users (id),
  CONSTRAINT fk_purchases_cancelled_by
    FOREIGN KEY (cancelled_by) REFERENCES users (id),
  CONSTRAINT chk_purchases_total CHECK (total_cost >= 0),
  -- A cancelled purchase keeps who received it, if it had been received.
  CONSTRAINT chk_purchases_receipt_fields CHECK (
    (status = 'received' AND received_by IS NOT NULL
      AND received_at IS NOT NULL)
    OR (status = 'draft' AND received_by IS NULL
      AND received_at IS NULL)
    OR status = 'cancelled'
  ),
  CONSTRAINT chk_purchases_payment_fields CHECK (
    payment_status = 'paid'
    OR (paid_on IS NULL AND payment_method_id IS NULL AND paid_by IS NULL)
  ),
  CONSTRAINT chk_purchases_cancellation CHECK (
    (status = 'cancelled' AND cancelled_at IS NOT NULL
      AND cancelled_by IS NOT NULL AND cancel_reason IS NOT NULL
      AND TRIM(cancel_reason) <> '')
    OR
    (status <> 'cancelled' AND cancelled_at IS NULL
      AND cancelled_by IS NULL AND cancel_reason IS NULL)
  )
) ENGINE=InnoDB;

CREATE TABLE purchase_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purchase_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  quantity DECIMAL(14,3) NOT NULL,
  unit_cost DECIMAL(10,2) NOT NULL,
  line_total DECIMAL(12,2)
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

-- ---------------------------------------------------------------------
-- Stock leaving without a sale: internal consumption (coffee beans, sugar,
-- cups used for drinks) and damaged goods.
-- ---------------------------------------------------------------------

CREATE TABLE inventory_operations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  operation_type ENUM('internal_consumption', 'damaged') NOT NULL,
  operation_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  status ENUM('draft', 'posted', 'cancelled') NOT NULL DEFAULT 'draft',
  notes VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  posted_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  posted_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_inventory_operations_status_date (status, operation_date),
  KEY ix_inventory_operations_created_by (created_by),
  KEY ix_inventory_operations_posted_by (posted_by),
  CONSTRAINT fk_inventory_operations_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_inventory_operations_posted_by
    FOREIGN KEY (posted_by) REFERENCES users (id),
  CONSTRAINT chk_inventory_operations_posted CHECK (
    (status = 'posted' AND posted_at IS NOT NULL AND posted_by IS NOT NULL)
    OR (status <> 'posted' AND posted_at IS NULL AND posted_by IS NULL)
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

-- Stock count: sets the stock to what was counted. It is also how a
-- correction in either direction is recorded (e.g. an item found again).
CREATE TABLE stock_counts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  status ENUM('draft', 'posted', 'cancelled') NOT NULL DEFAULT 'draft',
  notes VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  posted_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  posted_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_stock_counts_status_created (status, created_at),
  KEY ix_stock_counts_created_by (created_by),
  KEY ix_stock_counts_posted_by (posted_by),
  CONSTRAINT fk_stock_counts_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_stock_counts_posted_by
    FOREIGN KEY (posted_by) REFERENCES users (id),
  CONSTRAINT chk_stock_counts_posted CHECK (
    (status = 'posted' AND posted_at IS NOT NULL AND posted_by IS NOT NULL)
    OR (status <> 'posted' AND posted_at IS NULL AND posted_by IS NULL)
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

-- ---------------------------------------------------------------------
-- Inventory movements: the only thing that changes product_stock. Each
-- movement comes from exactly one source line and can never be edited or
-- deleted. A sale_cancellation gives back what the sale took; a
-- purchase_cancellation takes out what the purchase brought in.
-- ---------------------------------------------------------------------

CREATE TABLE inventory_movements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  movement_type ENUM(
    'purchase', 'sale', 'sale_cancellation',
    'internal_consumption', 'damaged', 'stock_count',
    'purchase_cancellation'
  ) NOT NULL,
  quantity_delta DECIMAL(14,3) NOT NULL,
  purchase_line_id BIGINT UNSIGNED NULL,
  invoice_line_id BIGINT UNSIGNED NULL,
  operation_line_id BIGINT UNSIGNED NULL,
  stock_count_line_id BIGINT UNSIGNED NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_movements_purchase_line_type (purchase_line_id, movement_type),
  UNIQUE KEY uq_movements_invoice_line_type (invoice_line_id, movement_type),
  UNIQUE KEY uq_movements_operation_line (operation_line_id),
  UNIQUE KEY uq_movements_stock_count_line (stock_count_line_id),
  KEY ix_inventory_movements_product_date (product_id, created_at),
  KEY ix_inventory_movements_type_date (movement_type, created_at),
  KEY ix_inventory_movements_created_by (created_by),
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
  CONSTRAINT fk_inventory_movements_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT chk_inventory_movements_one_source CHECK (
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
  CONSTRAINT chk_inventory_movements_sign CHECK (
    (movement_type IN ('purchase', 'sale_cancellation') AND quantity_delta > 0)
    OR
    (movement_type IN ('sale', 'internal_consumption', 'damaged',
      'purchase_cancellation') AND quantity_delta < 0)
    OR
    (movement_type = 'stock_count' AND quantity_delta <> 0)
  )
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Expenses (rent, bills, salaries...). They do not touch the stock. A wrong
-- one is cancelled with a reason (cancelled_at is set), never deleted.
-- ---------------------------------------------------------------------

CREATE TABLE expense_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  icon VARCHAR(40) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_expense_categories_code (code),
  UNIQUE KEY uq_expense_categories_name (name)
) ENGINE=InnoDB;

CREATE TABLE expenses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  category_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(150) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  expense_date DATE NOT NULL,
  payment_method_id BIGINT UNSIGNED NOT NULL,
  is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  notes VARCHAR(255) NULL,
  cancelled_at DATETIME NULL,
  cancelled_by BIGINT UNSIGNED NULL,
  cancel_reason VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_expenses_category_date (category_id, expense_date),
  KEY ix_expenses_date (expense_date),
  KEY ix_expenses_payment_method (payment_method_id),
  KEY ix_expenses_created_by (created_by),
  KEY ix_expenses_cancelled_by (cancelled_by),
  CONSTRAINT fk_expenses_category
    FOREIGN KEY (category_id) REFERENCES expense_categories (id),
  CONSTRAINT fk_expenses_payment_method
    FOREIGN KEY (payment_method_id) REFERENCES payment_methods (id),
  CONSTRAINT fk_expenses_created_by
    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_expenses_cancelled_by
    FOREIGN KEY (cancelled_by) REFERENCES users (id),
  CONSTRAINT chk_expenses_amount CHECK (amount > 0),
  CONSTRAINT chk_expenses_cancellation CHECK (
    (cancelled_at IS NULL AND cancelled_by IS NULL AND cancel_reason IS NULL)
    OR
    (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL
      AND cancel_reason IS NOT NULL AND TRIM(cancel_reason) <> '')
  )
) ENGINE=InnoDB;

-- Who did what: settings changes, cancellations, sign-ins...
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
  KEY ix_audit_logs_date (created_at),
  CONSTRAINT fk_audit_logs_user
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- =====================================================================
-- Functions and triggers
-- =====================================================================

DELIMITER $$

-- Phone numbers: drops spaces, dashes, dots and brackets, then turns
-- +970 / +972 / 00970 / 00972 / 970 / 972 into a leading 0.
-- "+970 59 123 4567" -> "0591234567". Anything else is returned as typed,
-- and the CHECK on customers.phone refuses it.
CREATE FUNCTION fn_normalize_phone(p_phone VARCHAR(30))
RETURNS VARCHAR(30)
DETERMINISTIC
NO SQL
BEGIN
  DECLARE v VARCHAR(30);

  IF p_phone IS NULL THEN
    RETURN NULL;
  END IF;

  SET v = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
            TRIM(p_phone), ' ', ''), '-', ''), '.', ''), '(', ''), ')', ''),
            CHAR(9), '');

  IF v LIKE '+970%' OR v LIKE '+972%' THEN
    SET v = CONCAT('0', SUBSTRING(v, 5));
  ELSEIF v LIKE '00970%' OR v LIKE '00972%' THEN
    SET v = CONCAT('0', SUBSTRING(v, 6));
  ELSEIF (v LIKE '970%' OR v LIKE '972%') AND CHAR_LENGTH(v) = 12 THEN
    SET v = CONCAT('0', SUBSTRING(v, 4));
  END IF;

  -- "+970 059..." keeps its own 0 after the country code.
  IF CHAR_LENGTH(v) = 11 AND v LIKE '005%' THEN
    SET v = SUBSTRING(v, 2);
  END IF;

  RETURN v;
END$$

CREATE TRIGGER trg_customers_before_insert
BEFORE INSERT ON customers
FOR EACH ROW
BEGIN
  SET NEW.phone = fn_normalize_phone(NEW.phone);
END$$

CREATE TRIGGER trg_customers_before_update
BEFORE UPDATE ON customers
FOR EACH ROW
BEGIN
  SET NEW.phone = fn_normalize_phone(NEW.phone);
END$$

-- ---------------------------------------------------------------------
-- Products
-- ---------------------------------------------------------------------

CREATE TRIGGER trg_products_create_stock
AFTER INSERT ON products
FOR EACH ROW
BEGIN
  INSERT INTO product_stock (product_id, quantity_on_hand)
  VALUES (NEW.id, 0);
END$$

-- ---------------------------------------------------------------------
-- Invoice lines: only on drafts, and only the line type that matches the
-- invoice type. Every change recalculates the invoice subtotal.
-- ---------------------------------------------------------------------

CREATE TRIGGER trg_invoice_lines_before_insert
BEFORE INSERT ON invoice_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  DECLARE v_type VARCHAR(24);
  DECLARE v_sellable BOOLEAN;
  DECLARE v_active BOOLEAN;

  SELECT status, invoice_type INTO v_status, v_type
  FROM invoices WHERE id = NEW.invoice_id;

  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Invoice lines can only be added to draft invoices';
  END IF;

  IF v_type = 'cafe' AND NEW.line_type <> 'product' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A cafe invoice can only hold products';
  END IF;

  IF v_type = 'subscription' AND NEW.line_type <> 'subscription_plan' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A subscription invoice can only hold subscription plans';
  END IF;

  IF NEW.line_type = 'product' THEN
    SELECT is_sellable, is_active INTO v_sellable, v_active
    FROM products WHERE id = NEW.product_id;
    IF NOT v_sellable OR NOT v_active THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'This product is not for sale';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_invoice_lines_before_update
BEFORE UPDATE ON invoice_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);

  IF NEW.invoice_id <> OLD.invoice_id
    OR NEW.line_type <> OLD.line_type THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'An invoice line cannot change invoice or type';
  END IF;

  SELECT status INTO v_status FROM invoices WHERE id = OLD.invoice_id;
  IF v_status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only draft invoice lines can be changed';
  END IF;
END$$

CREATE TRIGGER trg_invoice_lines_before_delete
BEFORE DELETE ON invoice_lines
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  SELECT status INTO v_status FROM invoices WHERE id = OLD.invoice_id;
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
  SET subtotal_amount = (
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
  SET subtotal_amount = (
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
  SET subtotal_amount = (
    SELECT COALESCE(SUM(line_total), 0)
    FROM invoice_lines WHERE invoice_id = OLD.invoice_id
  )
  WHERE id = OLD.invoice_id;
END$$

-- ---------------------------------------------------------------------
-- Invoices: allowed status changes.
-- ---------------------------------------------------------------------

CREATE TRIGGER trg_invoices_before_insert
BEFORE INSERT ON invoices
FOR EACH ROW
BEGIN
  IF NEW.status <> 'draft' OR NEW.subtotal_amount <> 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A new invoice starts as an empty draft';
  END IF;
END$$

CREATE TRIGGER trg_invoices_before_update
BEFORE UPDATE ON invoices
FOR EACH ROW
BEGIN
  DECLARE v_expected DECIMAL(12,2);
  DECLARE v_line_count INT;
  DECLARE v_confirmed_count INT;

  IF OLD.status = 'cancelled' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A cancelled invoice cannot be changed';
  END IF;

  IF NEW.invoice_no <> OLD.invoice_no
    OR NEW.invoice_type <> OLD.invoice_type
    OR NEW.created_by <> OLD.created_by
    OR NEW.created_at <> OLD.created_at THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Invoice number, type and creator cannot be changed';
  END IF;

  -- Only the cancellation fields may change on a paid invoice.
  IF OLD.status = 'paid' THEN
    IF NEW.status NOT IN ('paid', 'cancelled')
      OR NEW.customer_id <> OLD.customer_id
      OR NEW.subtotal_amount <> OLD.subtotal_amount
      OR NEW.discount_amount <> OLD.discount_amount
      OR NOT (NEW.discount_reason <=> OLD.discount_reason)
      OR NOT (NEW.discount_by <=> OLD.discount_by)
      OR NOT (NEW.paid_at <=> OLD.paid_at) THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A paid invoice can only be cancelled';
    END IF;
  END IF;

  IF OLD.status = 'draft'
    AND NEW.status NOT IN ('draft', 'awaiting_payment', 'cancelled') THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A draft can only move to awaiting payment or cancelled';
  END IF;

  IF OLD.status = 'awaiting_payment'
    AND NEW.status NOT IN ('awaiting_payment', 'paid', 'cancelled') THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'An awaiting invoice can only become paid or cancelled';
  END IF;

  -- The discount is fixed once the invoice leaves the draft stage.
  IF OLD.status <> 'draft' AND (
      NEW.discount_amount <> OLD.discount_amount
      OR NOT (NEW.discount_reason <=> OLD.discount_reason)
      OR NOT (NEW.discount_by <=> OLD.discount_by)) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The discount can only be changed on a draft invoice';
  END IF;

  IF OLD.status <> 'draft' AND NEW.customer_id <> OLD.customer_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The customer can only be changed on a draft invoice';
  END IF;

  SELECT COALESCE(SUM(line_total), 0) INTO v_expected
  FROM invoice_lines WHERE invoice_id = OLD.id;
  IF NEW.subtotal_amount <> v_expected THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Invoice subtotal must equal the sum of its lines';
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'awaiting_payment' THEN
    SELECT COUNT(*) INTO v_line_count
    FROM invoice_lines WHERE invoice_id = OLD.id;
    IF v_line_count = 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An invoice needs at least one line before payment';
    END IF;
  END IF;

  IF OLD.status = 'awaiting_payment' AND NEW.status = 'paid' THEN
    SELECT COUNT(*) INTO v_confirmed_count
    FROM payments WHERE invoice_id = OLD.id AND status = 'confirmed';
    IF v_confirmed_count <> 1 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'An invoice needs one confirmed payment before being marked paid';
    END IF;
  END IF;
END$$

-- Paid: products sold piece by piece leave the stock.
-- Cancelled after payment: the stock comes back, subscriptions are voided.
CREATE TRIGGER trg_invoices_after_update
AFTER UPDATE ON invoices
FOR EACH ROW
BEGIN
  DECLARE v_confirmed_by BIGINT UNSIGNED;

  IF OLD.status <> 'paid' AND NEW.status = 'paid' THEN
    SELECT confirmed_by INTO v_confirmed_by
    FROM payments WHERE invoice_id = NEW.id AND status = 'confirmed';

    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta, invoice_line_id, created_by
    )
    SELECT il.product_id, 'sale', -il.quantity, il.id, v_confirmed_by
    FROM invoice_lines AS il
    JOIN products AS p ON p.id = il.product_id
    WHERE il.invoice_id = NEW.id
      AND il.line_type = 'product'
      AND p.deduct_on_sale = TRUE;
  END IF;

  IF OLD.status = 'paid' AND NEW.status = 'cancelled' THEN
    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta, invoice_line_id, created_by
    )
    SELECT im.product_id, 'sale_cancellation', -im.quantity_delta,
           im.invoice_line_id, NEW.cancelled_by
    FROM inventory_movements AS im
    JOIN invoice_lines AS il ON il.id = im.invoice_line_id
    WHERE il.invoice_id = NEW.id AND im.movement_type = 'sale';

    UPDATE subscriptions AS s
    JOIN invoice_lines AS il ON il.id = s.invoice_line_id
    SET s.status = 'voided',
        s.voided_at = NEW.cancelled_at,
        s.voided_by = NEW.cancelled_by,
        s.void_reason = NEW.cancel_reason
    WHERE il.invoice_id = NEW.id AND s.status = 'valid';
  END IF;
END$$

CREATE TRIGGER trg_invoices_before_delete
BEFORE DELETE ON invoices
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Invoices are never deleted; cancel them instead';
END$$

-- ---------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------

CREATE TRIGGER trg_payments_before_insert
BEFORE INSERT ON payments
FOR EACH ROW
BEGIN
  DECLARE v_invoice_status VARCHAR(24);
  DECLARE v_invoice_total DECIMAL(12,2);
  DECLARE v_method_active BOOLEAN;

  SELECT is_active INTO v_method_active
  FROM payment_methods WHERE id = NEW.payment_method_id;
  IF NOT v_method_active THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The payment method must be configured and active';
  END IF;

  SELECT status, total_amount INTO v_invoice_status, v_invoice_total
  FROM invoices WHERE id = NEW.invoice_id;
  IF v_invoice_status <> 'awaiting_payment' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A payment can only be recorded for an awaiting-payment invoice';
  END IF;

  -- Payment is always in full.
  IF NEW.amount <> v_invoice_total THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The payment must equal the invoice total (no partial payment)';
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
  DECLARE v_invoice_total DECIMAL(12,2);
  DECLARE v_method_active BOOLEAN;

  IF NEW.invoice_id <> OLD.invoice_id THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A payment cannot be moved to another invoice';
  END IF;

  IF OLD.status <> 'pending' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A confirmed or rejected payment cannot be changed';
  END IF;

  IF NEW.status = 'confirmed' THEN
    SELECT status, total_amount INTO v_invoice_status, v_invoice_total
    FROM invoices WHERE id = NEW.invoice_id;
    IF v_invoice_status <> 'awaiting_payment' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Only a payment of an awaiting-payment invoice can be confirmed';
    END IF;

    SELECT is_active INTO v_method_active
    FROM payment_methods WHERE id = NEW.payment_method_id;
    IF NOT v_method_active THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The payment method must be configured and active';
    END IF;

    IF NEW.amount <> v_invoice_total THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The payment must equal the invoice total (no partial payment)';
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

CREATE TRIGGER trg_payments_before_delete
BEFORE DELETE ON payments
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Payments are never deleted; reject a pending one instead';
END$$

-- ---------------------------------------------------------------------
-- Subscriptions and cards
-- ---------------------------------------------------------------------

-- A subscription is created after its invoice is paid, and must match the
-- plan line: same customer, same plan, card_count = number of cards sold,
-- and ends_on = starts_on + plan days - 1.
CREATE TRIGGER trg_subscriptions_before_insert
BEFORE INSERT ON subscriptions
FOR EACH ROW
BEGIN
  DECLARE v_invoice_status VARCHAR(24);
  DECLARE v_invoice_type VARCHAR(24);
  DECLARE v_invoice_customer BIGINT UNSIGNED;
  DECLARE v_line_type VARCHAR(24);
  DECLARE v_line_plan BIGINT UNSIGNED;
  DECLARE v_line_quantity DECIMAL(10,3);
  DECLARE v_plan_days SMALLINT UNSIGNED;
  DECLARE v_renewed_customer BIGINT UNSIGNED;

  SELECT i.status, i.invoice_type, i.customer_id,
         il.line_type, il.plan_id, il.quantity
    INTO v_invoice_status, v_invoice_type, v_invoice_customer,
         v_line_type, v_line_plan, v_line_quantity
  FROM invoice_lines AS il
  JOIN invoices AS i ON i.id = il.invoice_id
  WHERE il.id = NEW.invoice_line_id;

  SELECT duration_days INTO v_plan_days
  FROM subscription_plans WHERE id = NEW.plan_id;

  IF NEW.status <> 'valid'
    OR v_invoice_status <> 'paid'
    OR v_invoice_type <> 'subscription'
    OR v_line_type <> 'subscription_plan'
    OR v_invoice_customer <> NEW.customer_id
    OR v_line_plan <> NEW.plan_id
    OR v_line_quantity <> NEW.card_count THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A subscription must match a plan line on a paid subscription invoice';
  END IF;

  IF NEW.ends_on <> DATE_ADD(NEW.starts_on, INTERVAL v_plan_days - 1 DAY) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'ends_on must be starts_on plus the plan days minus one';
  END IF;

  IF NEW.renewal_of_id IS NOT NULL THEN
    SELECT customer_id INTO v_renewed_customer
    FROM subscriptions WHERE id = NEW.renewal_of_id;
    IF v_renewed_customer <> NEW.customer_id THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A renewal must belong to the same customer';
    END IF;
  END IF;
END$$

-- Purchase details never change; the only change is valid -> voided.
CREATE TRIGGER trg_subscriptions_before_update
BEFORE UPDATE ON subscriptions
FOR EACH ROW
BEGIN
  IF NEW.customer_id <> OLD.customer_id
    OR NEW.plan_id <> OLD.plan_id
    OR NEW.invoice_line_id <> OLD.invoice_line_id
    OR NOT (NEW.renewal_of_id <=> OLD.renewal_of_id)
    OR NEW.card_count <> OLD.card_count
    OR NEW.starts_on <> OLD.starts_on
    OR NEW.ends_on <> OLD.ends_on THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Subscription purchase details cannot be changed';
  END IF;

  IF OLD.status = 'voided' AND NEW.status <> 'voided' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A voided subscription cannot be brought back';
  END IF;
END$$

CREATE TRIGGER trg_subscriptions_after_update
AFTER UPDATE ON subscriptions
FOR EACH ROW
BEGIN
  IF OLD.status = 'valid' AND NEW.status = 'voided' THEN
    UPDATE subscription_cards
    SET status = 'voided', voided_at = NEW.voided_at
    WHERE subscription_id = NEW.id AND status = 'valid';
  END IF;
END$$

CREATE TRIGGER trg_subscriptions_before_delete
BEFORE DELETE ON subscriptions
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Subscriptions are never deleted';
END$$

CREATE TRIGGER trg_subscription_cards_before_insert
BEFORE INSERT ON subscription_cards
FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(24);
  DECLARE v_card_count SMALLINT UNSIGNED;
  DECLARE v_issued INT;

  SELECT status, card_count INTO v_status, v_card_count
  FROM subscriptions WHERE id = NEW.subscription_id FOR UPDATE;

  SELECT COUNT(*) INTO v_issued
  FROM subscription_cards WHERE subscription_id = NEW.subscription_id;

  IF NEW.status <> 'valid' OR v_status <> 'valid'
    OR v_issued >= v_card_count THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Cards can only be issued up to the paid card count of a valid subscription';
  END IF;
END$$

-- A card is voided only together with its subscription. Its sign-in can
-- be corrected while it is valid; printing updates the print counters.
CREATE TRIGGER trg_subscription_cards_before_update
BEFORE UPDATE ON subscription_cards
FOR EACH ROW
BEGIN
  DECLARE v_subscription_status VARCHAR(24);

  IF NEW.subscription_id <> OLD.subscription_id
    OR NEW.card_number <> OLD.card_number THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A card cannot change subscription or number';
  END IF;

  IF OLD.status = 'voided' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A voided card cannot be changed';
  END IF;

  IF NEW.status = 'voided' THEN
    SELECT status INTO v_subscription_status
    FROM subscriptions WHERE id = OLD.subscription_id;
    IF v_subscription_status <> 'voided' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'A card is voided only with its subscription';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_subscription_cards_before_delete
BEFORE DELETE ON subscription_cards
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Subscription cards are never deleted';
END$$

-- ---------------------------------------------------------------------
-- Purchases
-- ---------------------------------------------------------------------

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

-- Received: the quantities enter the stock. Cancelled after that: they leave
-- it, and product_stock refuses to go below zero.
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

-- ---------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------

CREATE TRIGGER trg_expenses_before_update
BEFORE UPDATE ON expenses
FOR EACH ROW
BEGIN
  IF OLD.cancelled_at IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A cancelled expense cannot be changed';
  END IF;
END$$

CREATE TRIGGER trg_expenses_before_delete
BEFORE DELETE ON expenses
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Expenses are never deleted; cancel them instead';
END$$

-- ---------------------------------------------------------------------
-- Internal consumption and damaged goods
-- ---------------------------------------------------------------------

CREATE TRIGGER trg_inventory_operations_before_update
BEFORE UPDATE ON inventory_operations
FOR EACH ROW
BEGIN
  DECLARE v_line_count INT;

  IF OLD.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A posted or cancelled inventory operation cannot be changed';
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

CREATE TRIGGER trg_inventory_operations_after_update
AFTER UPDATE ON inventory_operations
FOR EACH ROW
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'posted' THEN
    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta, operation_line_id, created_by
    )
    SELECT ol.product_id, NEW.operation_type, -ol.quantity, ol.id, NEW.posted_by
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

-- ---------------------------------------------------------------------
-- Stock counts
-- ---------------------------------------------------------------------

CREATE TRIGGER trg_stock_counts_before_update
BEFORE UPDATE ON stock_counts
FOR EACH ROW
BEGIN
  DECLARE v_line_count INT;

  IF OLD.status <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A posted or cancelled stock count cannot be changed';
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

CREATE TRIGGER trg_stock_counts_after_update
AFTER UPDATE ON stock_counts
FOR EACH ROW
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'posted' THEN
    INSERT INTO inventory_movements (
      product_id, movement_type, quantity_delta, stock_count_line_id, created_by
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

-- ---------------------------------------------------------------------
-- Inventory movements: each must match its posted source exactly.
-- ---------------------------------------------------------------------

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
    SET MESSAGE_TEXT = 'Inventory movements cannot be changed; record a correcting movement';
END$$

CREATE TRIGGER trg_inventory_movements_before_delete
BEFORE DELETE ON inventory_movements
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Inventory movements cannot be deleted; record a correcting movement';
END$$

DELIMITER ;
