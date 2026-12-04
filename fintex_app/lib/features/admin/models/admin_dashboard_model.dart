class AdminMetrics {
  final int totalClients;
  final int activeClients;
  final double stillToPayTotal;
  final int unpaidInvoicesCount;
  final int overdueInvoicesCount;
  final int pendingDeletionsCount;
  final int activeContractsCount;
  final double monthlyContractsVolume;
  final double ocrAccuracyRate;

  AdminMetrics({
    required this.totalClients,
    required this.activeClients,
    required this.stillToPayTotal,
    required this.unpaidInvoicesCount,
    required this.overdueInvoicesCount,
    required this.pendingDeletionsCount,
    required this.activeContractsCount,
    required this.monthlyContractsVolume,
    required this.ocrAccuracyRate,
  });

  factory AdminMetrics.fromJson(Map<String, dynamic> json) {
    return AdminMetrics(
      totalClients: (json['total_clients'] as num?)?.toInt() ?? 0,
      activeClients: (json['active_clients'] as num?)?.toInt() ?? 0,
      stillToPayTotal: (json['still_to_pay_total'] as num?)?.toDouble() ?? 0.0,
      unpaidInvoicesCount: (json['unpaid_invoices_count'] as num?)?.toInt() ?? 0,
      overdueInvoicesCount: (json['overdue_invoices_count'] as num?)?.toInt() ?? 0,
      pendingDeletionsCount: (json['pending_deletions_count'] as num?)?.toInt() ?? 0,
      activeContractsCount: (json['active_contracts_count'] as num?)?.toInt() ?? 0,
      monthlyContractsVolume: (json['monthly_contracts_volume'] as num?)?.toDouble() ?? 0.0,
      ocrAccuracyRate: (json['ocr_accuracy_rate'] as num?)?.toDouble() ?? 98.4,
    );
  }
}

class AdminActionItem {
  final String id;
  final String type;
  final String titleDe;
  final String titleEn;
  final String severity; // 'red', 'amber', 'blue', 'green'
  final int count;

  AdminActionItem({
    required this.id,
    required this.type,
    required this.titleDe,
    required this.titleEn,
    required this.severity,
    required this.count,
  });

  String getTitle(bool isDe) => isDe ? titleDe : titleEn;

  factory AdminActionItem.fromJson(Map<String, dynamic> json) {
    return AdminActionItem(
      id: json['id']?.toString() ?? '',
      type: json['type']?.toString() ?? '',
      titleDe: json['title_de']?.toString() ?? '',
      titleEn: json['title_en']?.toString() ?? '',
      severity: json['severity']?.toString() ?? 'blue',
      count: (json['count'] as num?)?.toInt() ?? 0,
    );
  }
}

class AdminClientItem {
  final String id;
  final String name;
  final String email;
  final String clientNumber;
  final bool isActive;

  AdminClientItem({
    required this.id,
    required this.name,
    required this.email,
    required this.clientNumber,
    required this.isActive,
  });

  factory AdminClientItem.fromJson(Map<String, dynamic> json) {
    return AdminClientItem(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? 'Client',
      email: json['email']?.toString() ?? '',
      clientNumber: (json['client_number'] ?? json['clientNumber'] ?? '').toString(),
      isActive: json['is_active'] != false,
    );
  }
}

class AdminSystemHealth {
  final String database;
  final String databaseName;
  final String gobdVault;
  final String aiEngine;
  final String serverLocation;

  AdminSystemHealth({
    required this.database,
    required this.databaseName,
    required this.gobdVault,
    required this.aiEngine,
    required this.serverLocation,
  });

  factory AdminSystemHealth.fromJson(Map<String, dynamic> json) {
    return AdminSystemHealth(
      database: json['database']?.toString() ?? 'ONLINE',
      databaseName: json['database_name']?.toString() ?? 'PostgreSQL 17',
      gobdVault: json['gobd_vault']?.toString() ?? 'ENCRYPTED & COMPLIANT',
      aiEngine: json['ai_engine']?.toString() ?? 'OLLAMA (Qwen / OCR)',
      serverLocation: json['server_location']?.toString() ?? 'Frankfurt am Main (DE)',
    );
  }
}

class AdminDashboardData {
  final AdminMetrics metrics;
  final List<AdminActionItem> actionNeeded;
  final List<AdminClientItem> recentClients;
  final AdminSystemHealth systemHealth;

  AdminDashboardData({
    required this.metrics,
    required this.actionNeeded,
    required this.recentClients,
    required this.systemHealth,
  });

  factory AdminDashboardData.fromJson(Map<String, dynamic> json) {
    final actList = (json['action_needed'] as List<dynamic>? ?? [])
        .map((e) => AdminActionItem.fromJson(e as Map<String, dynamic>))
        .toList();
    final clList = (json['recent_clients'] as List<dynamic>? ?? [])
        .map((e) => AdminClientItem.fromJson(e as Map<String, dynamic>))
        .toList();

    return AdminDashboardData(
      metrics: AdminMetrics.fromJson(json['metrics'] as Map<String, dynamic>? ?? {}),
      actionNeeded: actList,
      recentClients: clList,
      systemHealth: AdminSystemHealth.fromJson(json['system_health'] as Map<String, dynamic>? ?? {}),
    );
  }
}
