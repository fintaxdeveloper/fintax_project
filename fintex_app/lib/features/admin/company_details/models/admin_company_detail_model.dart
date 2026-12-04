class AdminSubmittedField {
  final String label;
  final String value;

  const AdminSubmittedField({required this.label, required this.value});

  factory AdminSubmittedField.fromJson(Map<String, dynamic> json) {
    return AdminSubmittedField(
      label: json['label']?.toString() ?? '',
      value: json['value']?.toString() ?? '',
    );
  }
}

class AdminDocExpiryInfo {
  final bool hasExpiry;
  final String? expiryDate;
  final String? formattedDate;
  final bool isExpired;
  final bool isExpiringSoon;
  final String? warningMessage;

  const AdminDocExpiryInfo({
    this.hasExpiry = false,
    this.expiryDate,
    this.formattedDate,
    this.isExpired = false,
    this.isExpiringSoon = false,
    this.warningMessage,
  });

  factory AdminDocExpiryInfo.fromJson(Map<String, dynamic> json) {
    return AdminDocExpiryInfo(
      hasExpiry: json['has_expiry'] == true,
      expiryDate: json['expiry_date']?.toString(),
      formattedDate: json['formatted_date']?.toString(),
      isExpired: json['is_expired'] == true,
      isExpiringSoon: json['is_expiring_soon'] == true,
      warningMessage: json['warning_message']?.toString(),
    );
  }
}

class AdminAttachedDoc {
  final String key;
  final String filename;
  final String? documentId;
  final AdminDocExpiryInfo? expiryInfo;

  const AdminAttachedDoc({
    required this.key,
    required this.filename,
    this.documentId,
    this.expiryInfo,
  });

  factory AdminAttachedDoc.fromJson(Map<String, dynamic> json) {
    return AdminAttachedDoc(
      key: json['key']?.toString() ?? '',
      filename: json['filename']?.toString() ?? '',
      documentId: json['documentId']?.toString(),
      expiryInfo: json['expiry_info'] is Map<String, dynamic>
          ? AdminDocExpiryInfo.fromJson(json['expiry_info'] as Map<String, dynamic>)
          : null,
    );
  }
}

class AdminChecklistItem {
  final String key;
  final String label;
  final String status;

  const AdminChecklistItem({
    required this.key,
    required this.label,
    required this.status,
  });

  factory AdminChecklistItem.fromJson(Map<String, dynamic> json) {
    return AdminChecklistItem(
      key: json['key']?.toString() ?? '',
      label: json['label']?.toString() ?? '',
      status: json['status']?.toString() ?? 'received',
    );
  }
}

class AdminHistoryEntry {
  final String timestamp;
  final String action;
  final String actor;

  const AdminHistoryEntry({
    required this.timestamp,
    required this.action,
    required this.actor,
  });

  factory AdminHistoryEntry.fromJson(Map<String, dynamic> json) {
    return AdminHistoryEntry(
      timestamp: json['timestamp']?.toString() ?? '',
      action: json['action']?.toString() ?? '',
      actor: json['actor']?.toString() ?? '',
    );
  }
}

class AdminCompanyDetailItem {
  final String clientId;
  final String clientName;
  final String clientNumber;
  final String title;
  final String shortTitle;
  final String receivedAt;
  final String deadlineAt;
  final int diffHours;
  final String urgency; // red, amber, grey
  final String status; // new, in_progress, query, done
  final String assignee;
  final bool agendaChecked;
  final String queryMessage;
  final String clientAppStatusText;
  final List<AdminSubmittedField> submittedData;
  final List<AdminAttachedDoc> documents;
  final List<AdminChecklistItem> checklist;
  final List<AdminHistoryEntry> history;

  const AdminCompanyDetailItem({
    required this.clientId,
    required this.clientName,
    required this.clientNumber,
    required this.title,
    required this.shortTitle,
    required this.receivedAt,
    required this.deadlineAt,
    required this.diffHours,
    required this.urgency,
    required this.status,
    required this.assignee,
    required this.agendaChecked,
    required this.queryMessage,
    required this.clientAppStatusText,
    required this.submittedData,
    required this.documents,
    required this.checklist,
    required this.history,
  });

  factory AdminCompanyDetailItem.fromJson(Map<String, dynamic> json) {
    return AdminCompanyDetailItem(
      clientId: json['client_id']?.toString() ?? '',
      clientName: json['client_name']?.toString() ?? 'Client',
      clientNumber: json['client_number']?.toString() ?? '',
      title: json['title']?.toString() ?? 'Company details',
      shortTitle: json['short_title']?.toString() ?? 'Company details',
      receivedAt: json['received_at']?.toString() ?? '',
      deadlineAt: json['deadline_at']?.toString() ?? '',
      diffHours: (json['diff_hours'] as num?)?.toInt() ?? 72,
      urgency: json['urgency']?.toString() ?? 'grey',
      status: json['status']?.toString() ?? 'new',
      assignee: json['assignee']?.toString() ?? 'M. Niazi',
      agendaChecked: json['agenda_checked'] == true,
      queryMessage: json['query_message']?.toString() ?? '',
      clientAppStatusText: json['client_app_status_text']?.toString() ?? 'Company details sent.',
      submittedData: (json['submitted_data'] as List<dynamic>? ?? [])
          .map((e) => AdminSubmittedField.fromJson(e as Map<String, dynamic>))
          .toList(),
      documents: (json['documents'] as List<dynamic>? ?? [])
          .map((e) => AdminAttachedDoc.fromJson(e as Map<String, dynamic>))
          .toList(),
      checklist: (json['checklist'] as List<dynamic>? ?? [])
          .map((e) => AdminChecklistItem.fromJson(e as Map<String, dynamic>))
          .toList(),
      history: (json['history'] as List<dynamic>? ?? [])
          .map((e) => AdminHistoryEntry.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}
