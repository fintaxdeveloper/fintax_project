import 'admin_dashboard_model.dart';

class DossierDocItem {
  final String key;
  bool present;
  String value;
  String? filename;
  String? documentId;
  String fileSource; // 'from_app', 'scan', 'by_office', 'none'
  String? origin; // 'client', 'internal', 'manual', null

  DossierDocItem({
    required this.key,
    required this.present,
    this.value = '',
    this.filename,
    this.documentId,
    this.fileSource = 'none',
    this.origin,
  });

  factory DossierDocItem.fromJson(String key, Map<String, dynamic>? json) {
    if (json == null) {
      return DossierDocItem(key: key, present: false);
    }
    return DossierDocItem(
      key: json['key']?.toString() ?? key,
      present: json['present'] == true,
      value: json['value']?.toString() ?? '',
      filename: json['filename']?.toString(),
      documentId: json['document_id']?.toString(),
      fileSource: json['file_source']?.toString() ?? 'none',
      origin: json['origin']?.toString(),
    );
  }
}

class DossierTaskItem {
  final String key;
  bool done;
  String? origin; // 'client', 'internal', 'manual', null

  DossierTaskItem({
    required this.key,
    required this.done,
    this.origin,
  });

  factory DossierTaskItem.fromJson(String key, Map<String, dynamic>? json) {
    if (json == null) {
      return DossierTaskItem(key: key, done: false);
    }
    return DossierTaskItem(
      key: json['key']?.toString() ?? key,
      done: json['done'] == true,
      origin: json['origin']?.toString(),
    );
  }
}

class ClientAppAreaCount {
  final int count;
  final bool urgent;

  const ClientAppAreaCount({required this.count, required this.urgent});

  factory ClientAppAreaCount.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const ClientAppAreaCount(count: 0, urgent: false);
    return ClientAppAreaCount(
      count: (json['count'] as num?)?.toInt() ?? 0,
      urgent: json['urgent'] == true,
    );
  }
}

class ClientDossierModel {
  final String clientId;
  final String clientNumber;
  final String name;
  String status; // 'aktiv' | 'archiv'
  String legalForm;
  String industry;
  String street;
  String zipCity;
  String email;
  String phone;
  String taxOffice;
  String taxNumber;
  String foundedDate;
  String teamMember;
  String comment;
  final Map<String, DossierDocItem> documents;
  final Map<String, DossierTaskItem> internalTasks;
  final int overdueInvoicesCount;
  final int unpaidInvoicesCount;
  final double openInvoicesAmount;
  final String worstInvoiceStage;
  final int todosOpenCount;
  final int todosOverdueCount;
  final int crmOpenCount;
  final ClientAppAreaCount companyDetailsCount;
  final ClientAppAreaCount contractsCount;
  final ClientAppAreaCount correspondenceCount;
  final ClientAppAreaCount bookkeepingCount;
  final ClientAppAreaCount payrollCount;
  final int totalOpenAppItems;
  int progress;
  String progressColor; // 'green' | 'amber' | 'red'
  bool dunningFlagged;

  ClientDossierModel({
    required this.clientId,
    required this.clientNumber,
    required this.name,
    required this.status,
    required this.legalForm,
    required this.industry,
    required this.street,
    required this.zipCity,
    required this.email,
    required this.phone,
    required this.taxOffice,
    required this.taxNumber,
    required this.foundedDate,
    required this.teamMember,
    required this.comment,
    required this.documents,
    required this.internalTasks,
    required this.overdueInvoicesCount,
    required this.unpaidInvoicesCount,
    required this.openInvoicesAmount,
    required this.worstInvoiceStage,
    required this.todosOpenCount,
    required this.todosOverdueCount,
    required this.crmOpenCount,
    required this.companyDetailsCount,
    required this.contractsCount,
    required this.correspondenceCount,
    required this.bookkeepingCount,
    required this.payrollCount,
    required this.totalOpenAppItems,
    required this.progress,
    required this.progressColor,
    required this.dunningFlagged,
  });

  static const List<String> allDocKeys = [
    'id_copy',
    'register_extract',
    'trade_registration',
    'tax_id',
    'tax_number',
    'sv_number',
    'iban',
    'health_insurer',
    'bg',
    'bg_pin',
    'company_number',
  ];

  static const List<String> allTaskKeys = [
    'agenda',
    'elster',
    'trade_reg_internal',
    'tax_registration',
    'obtain_tax_number',
    'obtain_bg',
    'obtain_bg_pin',
    'obtain_company_number',
  ];

  AdminClientItem toAdminClientItem() {
    return AdminClientItem(
      id: clientId,
      name: name,
      email: email,
      clientNumber: clientNumber,
      isActive: status == 'aktiv',
    );
  }

  void recomputeProgress() {
    const tenDocs = [
      'id_copy',
      'tax_id',
      'iban',
      'tax_number',
      'bg',
      'bg_pin',
      'company_number',
    ];
    const threeTasks = ['agenda', 'elster', 'tax_registration'];
    int ticked = 0;
    for (final k in tenDocs) {
      if (documents[k]?.present == true) ticked++;
    }
    for (final k in threeTasks) {
      if (internalTasks[k]?.done == true) ticked++;
    }
    progress = ticked * 10;
    progressColor = progress == 100
        ? 'green'
        : progress == 0
            ? 'red'
            : 'amber';
  }

  factory ClientDossierModel.fromJson(Map<String, dynamic> json) {
    final rawDocs = json['documents'] as Map<String, dynamic>? ?? {};
    final docs = <String, DossierDocItem>{};
    for (final k in allDocKeys) {
      docs[k] = DossierDocItem.fromJson(k, rawDocs[k] as Map<String, dynamic>?);
    }

    final rawTasks = json['internal_tasks'] as Map<String, dynamic>? ?? {};
    final tasks = <String, DossierTaskItem>{};
    for (final k in allTaskKeys) {
      tasks[k] = DossierTaskItem.fromJson(k, rawTasks[k] as Map<String, dynamic>?);
    }

    final appCounts = json['app_counts'] as Map<String, dynamic>? ?? {};

    return ClientDossierModel(
      clientId: json['client_id']?.toString() ?? json['id']?.toString() ?? '',
      clientNumber: json['client_number']?.toString() ?? '',
      name: json['name']?.toString() ?? 'Client',
      status: json['status']?.toString() ?? 'aktiv',
      legalForm: json['legal_form']?.toString() ?? 'GmbH',
      industry: json['industry']?.toString() ?? '',
      street: json['street']?.toString() ?? '',
      zipCity: json['zip_city']?.toString() ?? '',
      email: json['email']?.toString() ?? '',
      phone: json['phone']?.toString() ?? '',
      taxOffice: json['tax_office']?.toString() ?? '',
      taxNumber: json['tax_number']?.toString() ?? '',
      foundedDate: json['founded_date']?.toString() ?? '',
      teamMember: json['team_member']?.toString() ?? 'M. Niazi',
      comment: json['comment']?.toString() ?? '',
      documents: docs,
      internalTasks: tasks,
      overdueInvoicesCount: (json['overdue_invoices_count'] as num?)?.toInt() ?? 0,
      unpaidInvoicesCount: (json['unpaid_invoices_count'] as num?)?.toInt() ?? 0,
      openInvoicesAmount: (json['open_invoices_amount'] as num?)?.toDouble() ?? 0.0,
      worstInvoiceStage: json['worst_invoice_stage']?.toString() ?? 'Paid',
      todosOpenCount: (json['todos_open_count'] as num?)?.toInt() ?? 0,
      todosOverdueCount: (json['todos_overdue_count'] as num?)?.toInt() ?? 0,
      crmOpenCount: (json['crm_open_count'] as num?)?.toInt() ?? 0,
      companyDetailsCount: ClientAppAreaCount.fromJson(appCounts['company_details'] as Map<String, dynamic>?),
      contractsCount: ClientAppAreaCount.fromJson(appCounts['contracts'] as Map<String, dynamic>?),
      correspondenceCount: ClientAppAreaCount.fromJson(appCounts['correspondence'] as Map<String, dynamic>?),
      bookkeepingCount: ClientAppAreaCount.fromJson(appCounts['bookkeeping'] as Map<String, dynamic>?),
      payrollCount: ClientAppAreaCount.fromJson(appCounts['payroll'] as Map<String, dynamic>?),
      totalOpenAppItems: (appCounts['total_open'] as num?)?.toInt() ?? 0,
      progress: (json['progress'] as num?)?.toInt() ?? 0,
      progressColor: json['progress_color']?.toString() ?? 'amber',
      dunningFlagged: json['dunning_flagged'] == true,
    );
  }
}

class ClientOverviewKeyFigures {
  final int activeClients;
  final int completeClients;
  final int inProgressClients;
  final int openClients;
  final int todosOverdueTotal;

  const ClientOverviewKeyFigures({
    required this.activeClients,
    required this.completeClients,
    required this.inProgressClients,
    required this.openClients,
    required this.todosOverdueTotal,
  });

  factory ClientOverviewKeyFigures.fromJson(Map<String, dynamic>? json) {
    if (json == null) {
      return const ClientOverviewKeyFigures(
        activeClients: 0,
        completeClients: 0,
        inProgressClients: 0,
        openClients: 0,
        todosOverdueTotal: 0,
      );
    }
    return ClientOverviewKeyFigures(
      activeClients: (json['active_clients'] as num?)?.toInt() ?? 0,
      completeClients: (json['complete_clients'] as num?)?.toInt() ?? 0,
      inProgressClients: (json['in_progress_clients'] as num?)?.toInt() ?? 0,
      openClients: (json['open_clients'] as num?)?.toInt() ?? 0,
      todosOverdueTotal: (json['todos_overdue_total'] as num?)?.toInt() ?? 0,
    );
  }
}

class ClientOverviewSummary {
  final int dunningThreshold;
  final ClientOverviewKeyFigures keyFigures;
  final List<ClientDossierModel> clients;
  final List<ClientDossierModel> archivedClients;

  const ClientOverviewSummary({
    required this.dunningThreshold,
    required this.keyFigures,
    required this.clients,
    required this.archivedClients,
  });

  factory ClientOverviewSummary.fromJson(Map<String, dynamic> json) {
    final activeList = (json['clients'] as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(ClientDossierModel.fromJson)
        .toList();
    final archivedList = (json['archived_clients'] as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(ClientDossierModel.fromJson)
        .toList();

    return ClientOverviewSummary(
      dunningThreshold: (json['dunning_threshold'] as num?)?.toInt() ?? 2,
      keyFigures: ClientOverviewKeyFigures.fromJson(
        json['key_figures'] as Map<String, dynamic>?,
      ),
      clients: activeList,
      archivedClients: archivedList,
    );
  }

  /// Empty offline fallback when backend has no data
  static ClientOverviewSummary fallbackSeed() {
    return const ClientOverviewSummary(
      dunningThreshold: 2,
      keyFigures: ClientOverviewKeyFigures(
        activeClients: 0,
        completeClients: 0,
        inProgressClients: 0,
        openClients: 0,
        todosOverdueTotal: 0,
      ),
      clients: [],
      archivedClients: [],
    );
  }
}
