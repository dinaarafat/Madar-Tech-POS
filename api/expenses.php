<?php

declare(strict_types=1);

// Expenses: rent, bills, salaries... They do not touch the stock. A wrong one
// is cancelled with a reason, never deleted.

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/inventory.php';
require __DIR__ . '/lib/customers.php';
require __DIR__ . '/lib/purchases.php';

const EXPENSES_PAGE = 50;
const MAX_EXPENSE = 9999999;

const EXPENSE_SQL =
    'SELECT e.id, e.title, e.amount, e.expense_date, e.is_recurring, e.notes, e.cancelled_at, e.cancel_reason,
            c.code AS category, m.code AS payment_code, m.display_name AS payment,
            u.full_name AS employee, x.full_name AS cancelled_by
     FROM expenses AS e
     JOIN expense_categories AS c ON c.id = e.category_id
     JOIN payment_methods AS m ON m.id = e.payment_method_id
     JOIN users AS u ON u.id = e.created_by
     LEFT JOIN users AS x ON x.id = e.cancelled_by';

run_action([
    'list' => ['GET', 'list_expenses'],
    'summary' => ['GET', 'summarize_expenses'],
    'create' => ['POST', 'create_expense'],
    'update' => ['POST', 'update_expense'],
    'cancel' => ['POST', 'cancel_expense'],
]);

function expense_view(array $row): array
{
    return [
        'id' => (int) $row['id'],
        'title' => $row['title'],
        'category' => $row['category'],
        'amount' => (float) $row['amount'],
        'date' => $row['expense_date'],
        'payment_code' => $row['payment_code'],
        'payment' => $row['payment'],
        'recurring' => (bool) $row['is_recurring'],
        'notes' => $row['notes'] ?? '',
        'employee' => $row['employee'],
        'cancelled' => $row['cancelled_at'] !== null,
        'cancelled_by' => $row['cancelled_by'],
        'cancel_reason' => $row['cancel_reason'],
    ];
}

/** ?from=&to= (dates), category (code), q (title or notes), before (id): newest first. The amount leaves the cancelled out. */
function list_expenses(): never
{
    require_permission('expenses.read');
    $where = ['TRUE'];
    $params = [];
    $add = function (string $condition, mixed ...$values) use (&$where, &$params): void {
        $where[] = $condition;
        array_push($params, ...$values);
    };

    if ($from = query_date('from')) {
        $add('e.expense_date >= ?', $from);
    }
    if ($to = query_date('to')) {
        $add('e.expense_date <= ?', $to);
    }
    if (($category = query_text('category')) !== '') {
        $add('c.code = ?', $category);
    }
    if (($search = query_text('q')) !== '') {
        $add('(e.title LIKE ? OR e.notes LIKE ?)', like_pattern($search), like_pattern($search));
    }

    $totals = db_row(
        'SELECT COALESCE(SUM(e.cancelled_at IS NULL), 0) AS count, COALESCE(SUM(e.cancelled_at IS NOT NULL), 0) AS cancelled,
                COALESCE(SUM(IF(e.cancelled_at IS NULL, e.amount, 0)), 0) AS amount
         FROM expenses AS e JOIN expense_categories AS c ON c.id = e.category_id WHERE ' . implode(' AND ', $where),
        $params
    );

    if ($before = (int) query_text('before')) {
        $add('(e.expense_date, e.id) < (SELECT b.expense_date, b.id FROM expenses AS b WHERE b.id = ?)', $before);
    }
    $rows = db_query(
        EXPENSE_SQL . ' WHERE ' . implode(' AND ', $where)
            . ' ORDER BY e.expense_date DESC, e.id DESC LIMIT ' . (EXPENSES_PAGE + 1),
        $params
    )->fetchAll();

    send_ok([
        'items' => array_map(expense_view(...), array_slice($rows, 0, EXPENSES_PAGE)),
        'more' => count($rows) > EXPENSES_PAGE,
        'count' => (int) $totals['count'],
        'cancelled' => (int) $totals['cancelled'],
        'amount' => (float) $totals['amount'],
    ]);
}

/** This month's and last month's expenses, for the tiles and the side panels, and the choices of the form. */
function summarize_expenses(): never
{
    require_permission('expenses.read');
    $rows = db_query(
        EXPENSE_SQL . ' WHERE e.cancelled_at IS NULL AND e.expense_date >= ? AND e.expense_date < ?
         ORDER BY e.expense_date DESC, e.id DESC',
        [date('Y-m-01', strtotime('first day of last month')), date('Y-m-01', strtotime('first day of next month'))]
    )->fetchAll();

    send_ok([
        'expenses' => array_map(expense_view(...), $rows),
        'categories' => db_query("SELECT code, name AS label, COALESCE(icon, 'receipt') AS icon FROM expense_categories ORDER BY id")->fetchAll(),
        'payments' => payment_choices(),
    ]);
}

/**
 * {title, category (code), amount, date, payment_method (code), notes, recurring}
 * as the columns of expenses. Inside a transaction.
 * $before: the expense being changed; it may keep a payment method switched off since.
 */
function input_expense(?array $before = null): array
{
    $amount = parse_number(request_body()['amount'] ?? null, MAX_EXPENSE, 2);
    if (!$amount) {
        refuse('المبلغ رقم أكبر من صفر، بمنزلتين عشريتين على الأكثر.', 422, 'amount');
    }
    $category = db_row('SELECT id FROM expense_categories WHERE code = ?', [input_text('category')])
        ?? refuse('اختر التصنيف.', 422, 'category');
    $code = input_text('payment_method');
    $kept = $before && $code !== ''
        ? db_row('SELECT id FROM payment_methods WHERE id = ? AND code = ?', [$before['payment_method_id'], $code])
        : null;

    return [
        'title' => input_limited('title', 'اسم المصروف', 150) ?? refuse('اكتب اسم المصروف.', 422, 'title'),
        'category_id' => (int) $category['id'],
        'amount' => number_format($amount, 2, '.', ''),
        'expense_date' => input_past_date('date', 'التاريخ'),
        'payment_method_id' => $kept ? (int) $kept['id'] : payment_method_id($code),
        'is_recurring' => (int) ((request_body()['recurring'] ?? false) === true),
        'notes' => input_notes(),
    ];
}

function create_expense(): never
{
    $user = require_permission('expenses.manage');

    $id = transact(function () use ($user): int {
        $values = input_expense();
        db_query(
            'INSERT INTO expenses (' . implode(', ', array_keys($values)) . ', created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [...array_values($values), $user['id']]
        );
        $id = (int) db()->lastInsertId();
        audit('expenses.create', 'expense', $id, $values, (int) $user['id']);
        return $id;
    });

    send_ok(expense_by_id($id), 201);
}

function lock_expense(): array
{
    $expense = db_row('SELECT * FROM expenses WHERE id = ? FOR UPDATE', [input_id()]) ?? refuse('هذا المصروف غير موجود.', 404);
    if ($expense['cancelled_at'] !== null) {
        refuse('هذا المصروف ملغى من قبل.', 409);
    }
    return $expense;
}

function update_expense(): never
{
    $user = require_permission('expenses.manage');

    $id = transact(function () use ($user): int {
        $before = lock_expense();
        $values = input_expense($before);
        $changes = [];
        foreach ($values as $column => $value) {
            if ($before[$column] !== $value) {
                $changes[$column] = ['from' => $before[$column], 'to' => $value];
            }
        }
        if ($changes) {
            db_query(
                'UPDATE expenses SET ' . implode(', ', array_map(fn (string $column): string => "$column = ?", array_keys($values)))
                    . ' WHERE id = ?',
                [...array_values($values), $before['id']]
            );
            audit('expenses.update', 'expense', (int) $before['id'], ['title' => $values['title'], 'changes' => $changes], (int) $user['id']);
        }
        return (int) $before['id'];
    });

    send_ok(expense_by_id($id));
}

/** {id, reason} */
function cancel_expense(): never
{
    $user = require_permission('expenses.manage');
    $reason = input_reason();

    $id = transact(function () use ($user, $reason): int {
        $expense = lock_expense();
        db_query('UPDATE expenses SET cancelled_at = NOW(), cancelled_by = ?, cancel_reason = ? WHERE id = ?',
            [$user['id'], $reason, $expense['id']]);
        audit('expenses.cancel', 'expense', (int) $expense['id'], [
            'title' => $expense['title'], 'amount' => $expense['amount'], 'reason' => $reason,
        ], (int) $user['id']);
        return (int) $expense['id'];
    });

    send_ok(expense_by_id($id));
}

function expense_by_id(int $id): array
{
    return expense_view(db_row(EXPENSE_SQL . ' WHERE e.id = ?', [$id]));
}
