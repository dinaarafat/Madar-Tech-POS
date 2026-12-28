-- =====================================================================
-- مدار تك: حذف بيانات التجربة قبل الاستخدام الفعلي
--
-- يُشغَّل مرة واحدة فقط، قبل أول يوم عمل فعلي. الحذف نهائي، ولا يرجع
-- إلا من نسخة احتياطية (docs/BACKUP.md).
--
-- قبل التشغيل:
--   1. خذ نسخة احتياطية وتأكد أنها تُسترجع.
--   2. أوقف Apache من XAMPP حتى لا يسجل أحد شيئاً أثناء الحذف.
--   3. من Workbench سجّل الدخول بـ root (المستخدم madar_app لا يملك
--      صلاحية هذا الحذف).
--   4. اكتب تاريخ اليوم في السطر المشار إليه أدناه، وشغّل الملف كله.
--      بغير تاريخ اليوم لا يحذف الملف شيئاً، ويعرض الأعداد فقط.
--
-- يُحذف:
--   الفواتير والمدفوعات، والاشتراكات والبطاقات، والمشتريات، والمصروفات،
--   وكل العملاء، وحركات المخزون والاستهلاك والتالف والجرد، وسجل العمليات
--   الخاص بهذه البيانات.
--
-- يرجع إلى الصفر:
--   كميات كل المنتجات (سجّل الكميات الفعلية بعدها بالجرد)، وأرقام
--   الفواتير C- و S- والمشتريات P- وأرقام العضوية.
--
-- يبقى:
--   المستخدمون والصلاحيات، والمنتجات والتصنيفات والأسعار والصور، وخطط
--   الاشتراك، ووسائل الدفع وحساباتها، وبيانات المكان، وتصنيفات المصروفات،
--   والموردون، وباقي سجل العمليات (الدخول والمستخدمون والمنتجات والإعدادات).
-- =====================================================================

USE madar_pos;
SET NAMES utf8mb4;

-- >>> اكتب تاريخ اليوم هنا، مثل '2027-01-05'
SET @confirm_date = '0000-00-00';

-- >>> الموردون يبقون. لحذفهم أيضاً اكتب 'yes'
SET @delete_suppliers = 'no';

DROP PROCEDURE IF EXISTS go_live_cleanup;

DELIMITER $$

CREATE PROCEDURE go_live_cleanup()
BEGIN
  -- An error in the middle: the checks go back on, and running again finishes the work.
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    SET SESSION foreign_key_checks = 1;
    RESIGNAL;
  END;

  IF CONVERT(@confirm_date USING utf8mb4) COLLATE utf8mb4_0900_ai_ci
     <> DATE_FORMAT(CURRENT_DATE, '%Y-%m-%d') COLLATE utf8mb4_0900_ai_ci
     OR @confirm_date IS NULL THEN
    SELECT 'لم يُحذف شيء. اكتب تاريخ اليوم في @confirm_date ثم شغّل الملف كله.' AS result;
  ELSE
    -- TRUNCATE also restarts the ids, and leaves the triggers in place: they
    -- refuse every DELETE on these tables.
    SET SESSION foreign_key_checks = 0;

    TRUNCATE TABLE inventory_movements;
    TRUNCATE TABLE subscription_cards;
    TRUNCATE TABLE subscriptions;
    TRUNCATE TABLE payments;
    TRUNCATE TABLE invoice_lines;
    TRUNCATE TABLE invoices;
    TRUNCATE TABLE purchase_lines;
    TRUNCATE TABLE purchases;
    TRUNCATE TABLE inventory_operation_lines;
    TRUNCATE TABLE inventory_operations;
    TRUNCATE TABLE stock_count_lines;
    TRUNCATE TABLE stock_counts;
    TRUNCATE TABLE expenses;
    TRUNCATE TABLE customers;

    IF @delete_suppliers = 'yes' THEN
      TRUNCATE TABLE suppliers;
      DELETE FROM audit_logs WHERE id > 0 AND entity_type = 'supplier';
    END IF;

    SET SESSION foreign_key_checks = 1;

    UPDATE product_stock SET quantity_on_hand = 0 WHERE product_id > 0;

    UPDATE settings SET setting_value = '0'
    WHERE setting_key IN ('invoice.last_cafe_no', 'invoice.last_subscription_no', 'purchase.last_no');

    -- The new records take the ids of the old ones, so their old log would
    -- look like the log of the new.
    DELETE FROM audit_logs
    WHERE id > 0
      AND entity_type IN ('invoice', 'purchase', 'expense', 'customer', 'subscription',
                          'inventory_operation', 'stock_count');

    SELECT 'تم حذف بيانات التجربة.' AS result;
  END IF;
END$$

DELIMITER ;

CALL go_live_cleanup();
DROP PROCEDURE IF EXISTS go_live_cleanup;

-- بعد الحذف: كل الأعداد في أول 10 أسطر صفر، والباقي كما كان.
SELECT 'الفواتير' AS `البيان`, COUNT(*) AS `العدد` FROM invoices
UNION ALL SELECT 'المدفوعات', COUNT(*) FROM payments
UNION ALL SELECT 'الاشتراكات', COUNT(*) FROM subscriptions
UNION ALL SELECT 'البطاقات', COUNT(*) FROM subscription_cards
UNION ALL SELECT 'المشتريات', COUNT(*) FROM purchases
UNION ALL SELECT 'المصروفات', COUNT(*) FROM expenses
UNION ALL SELECT 'العملاء', COUNT(*) FROM customers
UNION ALL SELECT 'حركات المخزون', COUNT(*) FROM inventory_movements
UNION ALL SELECT 'منتجات كميتها ليست صفراً', COUNT(*) FROM product_stock WHERE quantity_on_hand <> 0
UNION ALL SELECT 'آخر رقم فاتورة أو شراء', COALESCE(MAX(CAST(setting_value AS UNSIGNED)), 0) FROM settings
  WHERE setting_key IN ('invoice.last_cafe_no', 'invoice.last_subscription_no', 'purchase.last_no')
UNION ALL SELECT 'الموردون', COUNT(*) FROM suppliers
UNION ALL SELECT 'المنتجات', COUNT(*) FROM products
UNION ALL SELECT 'المستخدمون', COUNT(*) FROM users
UNION ALL SELECT 'الـ triggers (المفروض 49)', COUNT(*) FROM information_schema.triggers
  WHERE trigger_schema = 'madar_pos';
