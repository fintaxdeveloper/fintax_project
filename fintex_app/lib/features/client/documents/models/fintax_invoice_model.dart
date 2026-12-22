/// One (part) payment FinTax recorded on an invoice.
class FinTaxInvoicePayment {
  final String id;
  final double amount;
  final String paidOn; // YYYY-MM-DD
  final String? note;

  FinTaxInvoicePayment({required this.id, required this.amount, required this.paidOn, this.note});

  factory FinTaxInvoicePayment.fromJson(Map<String, dynamic> json) {
    final n = (json['note'] ?? '').toString().trim();
    return FinTaxInvoicePayment(
      id: json['id']?.toString() ?? '',
      amount: (json['amount'] as num?)?.toDouble() ?? double.tryParse('${json['amount']}') ?? 0.0,
      paidOn: json['paid_on']?.toString() ?? '',
      note: n.isEmpty ? null : n,
    );
  }
}

class FinTaxInvoice {
  final String id;
  final String clientId;
  final String invoiceNumber;
  final String title;
  final String serviceDescription;
  final double amount;
  final String currency;
  final String invoiceDate;
  final String dueDate;
  final bool isPaid;
  final String? paidAt;
  final String computedStatus; // 'OPEN' | 'OVERDUE' | 'REMINDER' | 'PAID'
  final int overdueDays;
  final int dueInDays;
  final String badgeLabelDe;
  final String badgeLabelEn;
  final String badgeBgColor;
  final String badgeTextColor;
  final String? alertBannerDe;
  final String? alertBannerEn;
  final String? alertBannerType; // 'amber' | 'red' | 'green' | 'grey'
  final String? paymentRecipient;
  final String? paymentIban;
  final String? paymentBic;
  final String? paymentBank;
  /// Sum of the part payments so far
  final double paidAmount;
  /// Still to pay (0 when paid / closed)
  final double remainingAmount;
  final List<FinTaxInvoicePayment> payments;
  /// Amount the client reported as paid ("I have paid"), still being checked by FinTax
  final double? reportedAmount;
  final String? reportedOn;

  /// Some money received, rest still open.
  bool get isPartiallyPaid => !isPaid && !isClosed && paidAmount > 0 && remainingAmount > 0;

  /// Credited / cancelled / offset – nothing to pay.
  bool get isClosed => computedStatus == 'OTHER';

  FinTaxInvoice({
    required this.id,
    required this.clientId,
    required this.invoiceNumber,
    required this.title,
    required this.serviceDescription,
    required this.amount,
    required this.currency,
    required this.invoiceDate,
    required this.dueDate,
    required this.isPaid,
    this.paidAt,
    required this.computedStatus,
    required this.overdueDays,
    required this.dueInDays,
    required this.badgeLabelDe,
    required this.badgeLabelEn,
    required this.badgeBgColor,
    required this.badgeTextColor,
    this.alertBannerDe,
    this.alertBannerEn,
    this.alertBannerType,
    this.paymentRecipient,
    this.paymentIban,
    this.paymentBic,
    this.paymentBank,
    this.paidAmount = 0.0,
    double? remainingAmount,
    this.payments = const [],
    this.reportedAmount,
    this.reportedOn,
  }) : remainingAmount = remainingAmount ?? (isPaid ? 0.0 : amount);

  String getBadgeLabel(bool isDe) => isDe ? badgeLabelDe : badgeLabelEn;
  String? getAlertBanner(bool isDe) => isDe ? alertBannerDe : alertBannerEn;

  factory FinTaxInvoice.fromJson(Map<String, dynamic> json) {
    final pay = json['payment'] is Map ? Map<String, dynamic>.from(json['payment'] as Map) : const <String, dynamic>{};
    String? opt(dynamic v) {
      final s = (v ?? '').toString().trim();
      return s.isEmpty ? null : s;
    }
    return FinTaxInvoice(
      id: json['id']?.toString() ?? '',
      clientId: json['client_id']?.toString() ?? '',
      invoiceNumber: json['invoice_number']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      serviceDescription: json['service_description']?.toString() ?? '',
      amount: (json['amount'] as num?)?.toDouble() ?? 0.0,
      currency: json['currency']?.toString() ?? 'EUR',
      invoiceDate: json['invoice_date']?.toString() ?? '',
      dueDate: json['due_date']?.toString() ?? '',
      isPaid: json['is_paid'] == true,
      paidAt: json['paid_at']?.toString(),
      computedStatus: json['computed_status']?.toString() ?? 'OPEN',
      overdueDays: (json['overdue_days'] as num?)?.toInt() ?? 0,
      dueInDays: (json['due_in_days'] as num?)?.toInt() ?? 0,
      badgeLabelDe: json['badge_label_de']?.toString() ?? '',
      badgeLabelEn: json['badge_label_en']?.toString() ?? '',
      badgeBgColor: json['badge_bg_color']?.toString() ?? '#374151',
      badgeTextColor: json['badge_text_color']?.toString() ?? '#E5E7EB',
      alertBannerDe: json['alert_banner_de']?.toString(),
      alertBannerEn: json['alert_banner_en']?.toString(),
      alertBannerType: json['alert_banner_type']?.toString(),
      paymentRecipient: opt(pay['recipient']),
      paymentIban: opt(pay['iban']),
      paymentBic: opt(pay['bic']),
      paymentBank: opt(pay['bank']),
      paidAmount: (json['paid_amount'] as num?)?.toDouble() ?? 0.0,
      remainingAmount: (json['remaining_amount'] as num?)?.toDouble(),
      payments: (json['payments'] as List<dynamic>? ?? [])
          .whereType<Map>()
          .map((e) => FinTaxInvoicePayment.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      reportedAmount: json['payment_notice'] is Map ? ((json['payment_notice'] as Map)['amount'] as num?)?.toDouble() : null,
      reportedOn: json['payment_notice'] is Map ? (json['payment_notice'] as Map)['paid_on']?.toString() : null,
    );
  }
}

class FinTaxInvoicesSummary {
  final double stillToPay;
  final String currency;
  final int countOpen;
  final int countOverdue;
  final int countReminder;
  final int countPaid;
  final int countOther;
  final List<FinTaxInvoice> invoices;
  final List<FinTaxInvoice> actionNeeded;
  final Map<String, dynamic>? topNotification;

  FinTaxInvoicesSummary({
    required this.stillToPay,
    required this.currency,
    required this.countOpen,
    required this.countOverdue,
    required this.countReminder,
    required this.countPaid,
    this.countOther = 0,
    required this.invoices,
    required this.actionNeeded,
    this.topNotification,
  });

  factory FinTaxInvoicesSummary.fromJson(Map<String, dynamic> json) {
    final invList = (json['invoices'] as List<dynamic>? ?? [])
        .map((e) => FinTaxInvoice.fromJson(e as Map<String, dynamic>))
        .toList();
    final actionList = (json['action_needed'] as List<dynamic>? ?? [])
        .map((e) => FinTaxInvoice.fromJson(e as Map<String, dynamic>))
        .toList();

    final counts = json['counts'] as Map<String, dynamic>? ?? {};

    return FinTaxInvoicesSummary(
      stillToPay: (json['still_to_pay'] as num?)?.toDouble() ?? 0.0,
      currency: json['currency']?.toString() ?? 'EUR',
      countOpen: (counts['open'] as num?)?.toInt() ?? 0,
      countOverdue: (counts['overdue'] as num?)?.toInt() ?? 0,
      countReminder: (counts['reminder'] as num?)?.toInt() ?? 0,
      countPaid: (counts['paid'] as num?)?.toInt() ?? 0,
      countOther: (counts['other'] as num?)?.toInt() ?? 0,
      invoices: invList,
      actionNeeded: actionList,
      topNotification: json['top_notification'] as Map<String, dynamic>?,
    );
  }
}
