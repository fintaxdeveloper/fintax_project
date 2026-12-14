class BankAccountSlotModel {
  final String? id;
  final String bankName;
  final String last4;
  final String? iban;
  final bool statementPresent;
  final String? statementFilename;
  final int receiptsCount;

  const BankAccountSlotModel({
    this.id,
    required this.bankName,
    required this.last4,
    this.iban,
    this.statementPresent = false,
    this.statementFilename,
    this.receiptsCount = 0,
  });

  factory BankAccountSlotModel.fromJson(Map<String, dynamic> json) {
    final ibanStr = (json['iban'] ?? '').toString().trim();
    final rawLast4 = (json['last4'] ?? '').toString().trim();
    final computedLast4 = rawLast4.isNotEmpty
        ? rawLast4
        : (ibanStr.length >= 4 ? ibanStr.substring(ibanStr.length - 4) : '0000');
    final bank = (json['bank_name'] ?? json['account_name'] ?? 'Bank').toString().trim();
    return BankAccountSlotModel(
      id: json['id']?.toString(),
      bankName: bank.isNotEmpty ? bank : 'Bank',
      last4: computedLast4,
      iban: ibanStr.isNotEmpty ? ibanStr : null,
    );
  }

  /// One row of GET /api/bank/overview
  factory BankAccountSlotModel.fromOverview(Map<String, dynamic> json) {
    final bank = (json['bank_name'] ?? 'Bank').toString().trim();
    return BankAccountSlotModel(
      id: json['id']?.toString(),
      bankName: bank.isNotEmpty ? bank : 'Bank',
      last4: (json['last4'] ?? '').toString(),
      statementPresent: json['statement_present'] == true,
      statementFilename: json['statement_filename']?.toString(),
      receiptsCount: (json['receipts_count'] as num?)?.toInt() ?? 0,
    );
  }

  BankAccountSlotModel copyWith({
    bool? statementPresent,
    String? statementFilename,
    int? receiptsCount,
  }) {
    return BankAccountSlotModel(
      id: id,
      bankName: bankName,
      last4: last4,
      iban: iban,
      statementPresent: statementPresent ?? this.statementPresent,
      statementFilename: statementFilename ?? this.statementFilename,
      receiptsCount: receiptsCount ?? this.receiptsCount,
    );
  }
}

class BankEntryModel {
  final String id;
  final String date;
  final String text;
  final double amount;
  final String? receiptFilename;
  final String status; // 'matched' | 'missing' | 'problem' | 'requested' | 'no_receipt_needed'
  final String? problemReason;
  final String? clientAnswer;
  final String? fintaxQuery;
  final String? requestedAt;
  final String? lineKey;
  final String? processingStatus; // 'processing' | 'read' | 'failed'
  final String? processingError;

  const BankEntryModel({
    required this.id,
    required this.date,
    required this.text,
    required this.amount,
    this.receiptFilename,
    required this.status,
    this.problemReason,
    this.clientAnswer,
    this.fintaxQuery,
    this.requestedAt,
    this.lineKey,
    this.processingStatus,
    this.processingError,
  });

  factory BankEntryModel.fromMap(Map<String, dynamic> m) => BankEntryModel(
        id: (m['id'] ?? '').toString(),
        date: (m['date'] ?? '').toString(),
        text: (m['text'] ?? '').toString(),
        amount: (m['amount'] as num?)?.toDouble() ?? 0.0,
        receiptFilename: m['receipt_filename']?.toString(),
        status: (m['status'] ?? 'matched').toString(),
        problemReason: m['problem_reason']?.toString(),
        clientAnswer: m['client_answer']?.toString(),
        fintaxQuery: m['fintax_query']?.toString(),
        requestedAt: m['requested_at']?.toString(),
        lineKey: m['line_key']?.toString(),
        processingStatus: m['processing_status']?.toString(),
        processingError: m['processing_error']?.toString(),
      );
}

class BankReceiptModel {
  final String id;
  final String? documentId;
  final String date;
  final String filename;
  final String counterparty;
  final double amount;
  final String status; // 'matched' | 'problem'
  final String? problemReason;
  final String? processingStatus;
  final String? processingError;

  const BankReceiptModel({
    required this.id,
    this.documentId,
    required this.date,
    required this.filename,
    required this.counterparty,
    required this.amount,
    required this.status,
    this.problemReason,
    this.processingStatus,
    this.processingError,
  });

  factory BankReceiptModel.fromMap(Map<String, dynamic> m) => BankReceiptModel(
        id: (m['id'] ?? '').toString(),
        documentId: m['document_id']?.toString(),
        date: (m['date'] ?? '').toString(),
        filename: (m['filename'] ?? '').toString(),
        counterparty: (m['counterparty'] ?? '').toString(),
        amount: (m['amount'] as num?)?.toDouble() ?? 0.0,
        status: (m['status'] ?? 'matched').toString(),
        problemReason: m['problem_reason']?.toString(),
        processingStatus: m['processing_status']?.toString(),
        processingError: m['processing_error']?.toString(),
      );
}

class BankMonthModel {
  final String monthKey;
  final String labelEn;
  final String labelDe;
  final String? statementPdf;
  final String? statementDocumentId;
  final String? statementProcessingStatus;
  final String? statementProcessingError;
  final bool csvGenerated;
  final List<BankEntryModel> entries;
  final List<BankReceiptModel> receipts;

  const BankMonthModel({
    required this.monthKey,
    required this.labelEn,
    required this.labelDe,
    this.statementPdf,
    this.statementDocumentId,
    this.statementProcessingStatus,
    this.statementProcessingError,
    required this.csvGenerated,
    required this.entries,
    required this.receipts,
  });

  int get missingCount => entries.where((e) => e.status == 'missing' || e.status == 'requested').length;
  int get problemCount => entries.where((e) => e.status == 'problem').length + receipts.where((r) => r.status == 'problem').length;
  int get matchedCount => entries.where((e) => e.status == 'matched' || e.status == 'no_receipt_needed').length;
  bool get anyProcessing =>
      statementProcessingStatus == 'processing' ||
      entries.any((e) => e.processingStatus == 'processing') ||
      receipts.any((r) => r.processingStatus == 'processing');

  factory BankMonthModel.fromMap(Map<String, dynamic> m) {
    final rawEntries = (m['entries'] as List?) ?? [];
    final rawReceipts = (m['receipts'] as List?) ?? [];
    return BankMonthModel(
      monthKey: (m['month_key'] ?? '').toString(),
      labelEn: (m['label_en'] ?? m['month_key'] ?? '').toString(),
      labelDe: (m['label_de'] ?? m['month_key'] ?? '').toString(),
      statementPdf: m['statement_pdf']?.toString(),
      statementDocumentId: m['statement_document_id']?.toString(),
      statementProcessingStatus: m['statement_processing_status']?.toString(),
      statementProcessingError: m['statement_processing_error']?.toString(),
      csvGenerated: m['csv_generated'] == true,
      entries: rawEntries.whereType<Map>().map((e) => BankEntryModel.fromMap(Map<String, dynamic>.from(e))).toList(),
      receipts: rawReceipts.whereType<Map>().map((e) => BankReceiptModel.fromMap(Map<String, dynamic>.from(e))).toList(),
    );
  }
}

class BankModel {
  final int accountsCount;
  final int statementsCount;
  final int receiptsCount;
  final List<BankAccountSlotModel> accounts;
  /// ISO time the client pressed "Send to tax office" for this month (null = not yet sent).
  final String? submittedAt;
  /// Month closed by FinTax (CSV for Agenda generated) – no more uploads.
  final bool closed;
  /// Statements of this month that could not be assigned because no bank account is saved yet.
  final List<String> unassignedStatements;

  const BankModel({
    required this.accountsCount,
    required this.statementsCount,
    required this.receiptsCount,
    this.accounts = const [],
    this.submittedAt,
    this.closed = false,
    this.unassignedStatements = const [],
  });

  factory BankModel.empty() => const BankModel(
        accountsCount: 0,
        statementsCount: 0,
        receiptsCount: 0,
        accounts: [],
      );

  /// From GET /api/bank/overview
  factory BankModel.fromOverview(Map<String, dynamic> m) {
    final rows = (m['accounts'] as List?) ?? const [];
    final accounts = rows
        .whereType<Map>()
        .map((e) => BankAccountSlotModel.fromOverview(Map<String, dynamic>.from(e)))
        .toList();
    return BankModel(
      accountsCount: accounts.length,
      statementsCount: (m['statements_count'] as num?)?.toInt() ?? 0,
      receiptsCount: (m['receipts_count'] as num?)?.toInt() ?? 0,
      accounts: accounts,
      submittedAt: m['submitted_at']?.toString(),
      closed: m['closed'] == true,
      unassignedStatements: ((m['unassigned_statements'] as List?) ?? const []).map((e) => e.toString()).toList(),
    );
  }
}
