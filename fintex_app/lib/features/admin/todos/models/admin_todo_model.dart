class ClientTodoConfigModel {
  bool payrollActive;
  String payrollTaxRhythm; // 'monthly' | 'quarterly' | 'yearly'
  String bookkeepingRhythm; // 'monthly' | 'quarterly' | 'yearly'
  String legalFormType; // 'corporation' | 'sole_proprietorship'
  String startMonth; // 'YYYY-MM'

  ClientTodoConfigModel({
    required this.payrollActive,
    required this.payrollTaxRhythm,
    required this.bookkeepingRhythm,
    required this.legalFormType,
    required this.startMonth,
  });

  factory ClientTodoConfigModel.fromJson(Map<String, dynamic>? json) {
    if (json == null) {
      return ClientTodoConfigModel(
        payrollActive: false,
        payrollTaxRhythm: 'quarterly',
        bookkeepingRhythm: 'monthly',
        legalFormType: 'corporation',
        startMonth: '2026-09',
      );
    }
    return ClientTodoConfigModel(
      payrollActive: json['payroll_active'] == true,
      payrollTaxRhythm: json['payroll_tax_rhythm']?.toString() ?? 'quarterly',
      bookkeepingRhythm: json['bookkeeping_rhythm']?.toString() ?? 'monthly',
      legalFormType: json['legal_form_type']?.toString() ?? 'corporation',
      startMonth: json['start_month']?.toString() ?? '2026-09',
    );
  }
}

class TodoTaskColumnDefModel {
  final String key;
  final String labelEn;
  final String labelDe;

  const TodoTaskColumnDefModel({
    required this.key,
    required this.labelEn,
    required this.labelDe,
  });

  factory TodoTaskColumnDefModel.fromJson(Map<String, dynamic> json) {
    return TodoTaskColumnDefModel(
      key: json['key']?.toString() ?? '',
      labelEn: json['label_en']?.toString() ?? '',
      labelDe: json['label_de']?.toString() ?? '',
    );
  }
}

class TodoGeneratedCellModel {
  final String cellKey;
  final String taskKey;
  final String labelEn;
  final String labelDe;
  String status; // 'open' | 'in_progress' | 'done'
  final String deadlineIso;
  final String deadlineDisplay;
  final int diffDays;
  final bool isOverdue;
  final bool isWithin14Days;

  TodoGeneratedCellModel({
    required this.cellKey,
    required this.taskKey,
    required this.labelEn,
    required this.labelDe,
    required this.status,
    required this.deadlineIso,
    required this.deadlineDisplay,
    required this.diffDays,
    required this.isOverdue,
    required this.isWithin14Days,
  });

  factory TodoGeneratedCellModel.fromJson(Map<String, dynamic> json) {
    return TodoGeneratedCellModel(
      cellKey: json['cell_key']?.toString() ?? '',
      taskKey: json['task_key']?.toString() ?? '',
      labelEn: json['label_en']?.toString() ?? '',
      labelDe: json['label_de']?.toString() ?? '',
      status: json['status']?.toString() ?? 'open',
      deadlineIso: json['deadline_iso']?.toString() ?? '',
      deadlineDisplay: json['deadline_display']?.toString() ?? '',
      diffDays: (json['diff_days'] as num?)?.toInt() ?? 0,
      isOverdue: json['is_overdue'] == true,
      isWithin14Days: json['is_within_14_days'] == true,
    );
  }
}

class TodoGeneratedPeriodRowModel {
  final String periodKey;
  final String periodLabelEn;
  final String periodLabelDe;
  final bool hasOverdue;
  final List<TodoGeneratedCellModel> cells;

  const TodoGeneratedPeriodRowModel({
    required this.periodKey,
    required this.periodLabelEn,
    required this.periodLabelDe,
    required this.hasOverdue,
    required this.cells,
  });

  factory TodoGeneratedPeriodRowModel.fromJson(Map<String, dynamic> json) {
    return TodoGeneratedPeriodRowModel(
      periodKey: json['period_key']?.toString() ?? '',
      periodLabelEn: json['period_label_en']?.toString() ?? '',
      periodLabelDe: json['period_label_de']?.toString() ?? '',
      hasOverdue: json['has_overdue'] == true,
      cells: (json['cells'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(TodoGeneratedCellModel.fromJson)
          .toList(),
    );
  }
}

class TodoGeneratedSectionModel {
  final String sectionKey;
  final String titleEn;
  final String titleDe;
  final int openCount;
  final int overdueCount;
  final List<TodoTaskColumnDefModel> columns;
  final List<TodoGeneratedPeriodRowModel> rows;

  const TodoGeneratedSectionModel({
    required this.sectionKey,
    required this.titleEn,
    required this.titleDe,
    required this.openCount,
    required this.overdueCount,
    required this.columns,
    required this.rows,
  });

  factory TodoGeneratedSectionModel.fromJson(Map<String, dynamic> json) {
    return TodoGeneratedSectionModel(
      sectionKey: json['section_key']?.toString() ?? '',
      titleEn: json['title_en']?.toString() ?? '',
      titleDe: json['title_de']?.toString() ?? '',
      openCount: (json['open_count'] as num?)?.toInt() ?? 0,
      overdueCount: (json['overdue_count'] as num?)?.toInt() ?? 0,
      columns: (json['columns'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(TodoTaskColumnDefModel.fromJson)
          .toList(),
      rows: (json['rows'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(TodoGeneratedPeriodRowModel.fromJson)
          .toList(),
    );
  }
}

class ClientTodoPageModel {
  final String clientId;
  final String clientNumber;
  final String clientName;
  final ClientTodoConfigModel config;
  final List<TodoGeneratedSectionModel> sections;
  final int openCount;
  final int overdueCount;
  final int within14DaysCount;

  const ClientTodoPageModel({
    required this.clientId,
    required this.clientNumber,
    required this.clientName,
    required this.config,
    required this.sections,
    required this.openCount,
    required this.overdueCount,
    required this.within14DaysCount,
  });

  factory ClientTodoPageModel.fromJson(Map<String, dynamic> json) {
    final summary = json['summary'] as Map<String, dynamic>? ?? {};
    return ClientTodoPageModel(
      clientId: json['client_id']?.toString() ?? '',
      clientNumber: json['client_number']?.toString() ?? '',
      clientName: json['client_name']?.toString() ?? 'Client',
      config: ClientTodoConfigModel.fromJson(json['config'] as Map<String, dynamic>?),
      sections: (json['sections'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(TodoGeneratedSectionModel.fromJson)
          .toList(),
      openCount: (summary['open_count'] as num?)?.toInt() ?? 0,
      overdueCount: (summary['overdue_count'] as num?)?.toInt() ?? 0,
      within14DaysCount: (summary['within_14_days_count'] as num?)?.toInt() ?? 0,
    );
  }
}

class DeadlineItemFlatModel {
  final String clientId;
  final String clientNumber;
  final String clientName;
  final String sectionKey;
  final String periodKey;
  final String periodLabelEn;
  final String periodLabelDe;
  final String taskKey;
  final String taskLabelEn;
  final String taskLabelDe;
  final String cellKey;
  final String status;
  final String deadlineIso;
  final String deadlineDisplay;
  final int diffDays;
  final bool isOverdue;
  final bool isWithin14Days;

  const DeadlineItemFlatModel({
    required this.clientId,
    required this.clientNumber,
    required this.clientName,
    required this.sectionKey,
    required this.periodKey,
    required this.periodLabelEn,
    required this.periodLabelDe,
    required this.taskKey,
    required this.taskLabelEn,
    required this.taskLabelDe,
    required this.cellKey,
    required this.status,
    required this.deadlineIso,
    required this.deadlineDisplay,
    required this.diffDays,
    required this.isOverdue,
    required this.isWithin14Days,
  });

  factory DeadlineItemFlatModel.fromJson(Map<String, dynamic> json) {
    return DeadlineItemFlatModel(
      clientId: json['client_id']?.toString() ?? '',
      clientNumber: json['client_number']?.toString() ?? '',
      clientName: json['client_name']?.toString() ?? '',
      sectionKey: json['section_key']?.toString() ?? '',
      periodKey: json['period_key']?.toString() ?? '',
      periodLabelEn: json['period_label_en']?.toString() ?? '',
      periodLabelDe: json['period_label_de']?.toString() ?? '',
      taskKey: json['task_key']?.toString() ?? '',
      taskLabelEn: json['task_label_en']?.toString() ?? '',
      taskLabelDe: json['task_label_de']?.toString() ?? '',
      cellKey: json['cell_key']?.toString() ?? '',
      status: json['status']?.toString() ?? 'open',
      deadlineIso: json['deadline_iso']?.toString() ?? '',
      deadlineDisplay: json['deadline_display']?.toString() ?? '',
      diffDays: (json['diff_days'] as num?)?.toInt() ?? 0,
      isOverdue: json['is_overdue'] == true,
      isWithin14Days: json['is_within_14_days'] == true,
    );
  }
}

class ClientTodoOverviewRowModel {
  final String clientId;
  final String clientNumber;
  final String clientName;
  final int overdueCount;
  final int within14DaysCount;
  final int openCount;
  final DeadlineItemFlatModel? nextDeadline;

  const ClientTodoOverviewRowModel({
    required this.clientId,
    required this.clientNumber,
    required this.clientName,
    required this.overdueCount,
    required this.within14DaysCount,
    required this.openCount,
    this.nextDeadline,
  });

  factory ClientTodoOverviewRowModel.fromJson(Map<String, dynamic> json) {
    return ClientTodoOverviewRowModel(
      clientId: json['client_id']?.toString() ?? '',
      clientNumber: json['client_number']?.toString() ?? '',
      clientName: json['client_name']?.toString() ?? '',
      overdueCount: (json['overdue_count'] as num?)?.toInt() ?? 0,
      within14DaysCount: (json['within_14_days_count'] as num?)?.toInt() ?? 0,
      openCount: (json['open_count'] as num?)?.toInt() ?? 0,
      nextDeadline: json['next_deadline'] is Map<String, dynamic>
          ? DeadlineItemFlatModel.fromJson(json['next_deadline'] as Map<String, dynamic>)
          : null,
    );
  }
}

class AllClientsTodosModel {
  final int overdueCount;
  final int within14DaysCount;
  final int allOpenCount;
  final List<ClientTodoOverviewRowModel> byClient;
  final List<DeadlineItemFlatModel> byDeadline;

  const AllClientsTodosModel({
    required this.overdueCount,
    required this.within14DaysCount,
    required this.allOpenCount,
    required this.byClient,
    required this.byDeadline,
  });

  factory AllClientsTodosModel.fromJson(Map<String, dynamic> json) {
    final counts = json['counts'] as Map<String, dynamic>? ?? {};
    return AllClientsTodosModel(
      overdueCount: (counts['overdue'] as num?)?.toInt() ?? 0,
      within14DaysCount: (counts['within_14_days'] as num?)?.toInt() ?? 0,
      allOpenCount: (counts['all_open'] as num?)?.toInt() ?? 0,
      byClient: (json['by_client'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(ClientTodoOverviewRowModel.fromJson)
          .toList(),
      byDeadline: (json['by_deadline'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(DeadlineItemFlatModel.fromJson)
          .toList(),
    );
  }
}
