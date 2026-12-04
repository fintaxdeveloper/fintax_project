class CrmContactModel {
  final String id;
  final String name;
  final String role;
  final String phone;
  final String email;
  final bool whatsappConsent;

  const CrmContactModel({
    required this.id,
    required this.name,
    required this.role,
    required this.phone,
    required this.email,
    required this.whatsappConsent,
  });

  factory CrmContactModel.fromJson(Map<String, dynamic> json) {
    return CrmContactModel(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      role: json['role']?.toString() ?? '',
      phone: json['phone']?.toString() ?? '',
      email: json['email']?.toString() ?? '',
      whatsappConsent: json['whatsapp_consent'] == true,
    );
  }
}

class CrmFollowUpModel {
  final String id;
  final String text;
  final String dueDate;
  final String dueDisplay;
  final String assignee;
  final bool done;
  final bool isOverdue;

  const CrmFollowUpModel({
    required this.id,
    required this.text,
    required this.dueDate,
    required this.dueDisplay,
    required this.assignee,
    required this.done,
    required this.isOverdue,
  });

  factory CrmFollowUpModel.fromJson(Map<String, dynamic> json) {
    return CrmFollowUpModel(
      id: json['id']?.toString() ?? '',
      text: json['text']?.toString() ?? '',
      dueDate: json['due_date']?.toString() ?? '',
      dueDisplay: json['due_display']?.toString() ?? '',
      assignee: json['assignee']?.toString() ?? 'Mustafa',
      done: json['done'] == true,
      isOverdue: json['is_overdue'] == true,
    );
  }
}

class CrmAppointmentModel {
  final String id;
  final String title;
  final String dateIso;
  final String displayTime;
  final String channel;
  final String assignee;

  const CrmAppointmentModel({
    required this.id,
    required this.title,
    required this.dateIso,
    required this.displayTime,
    required this.channel,
    required this.assignee,
  });

  factory CrmAppointmentModel.fromJson(Map<String, dynamic> json) {
    return CrmAppointmentModel(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      dateIso: json['date_iso']?.toString() ?? '',
      displayTime: json['display_time']?.toString() ?? '',
      channel: json['channel']?.toString() ?? 'Phone',
      assignee: json['assignee']?.toString() ?? 'M. Niazi',
    );
  }
}

class CrmTimelineEntryModel {
  final String id;
  final String channel; // 'call' | 'email' | 'whatsapp' | 'note' | 'appointment' | 'app_item' | 'invoice'
  final String timestampIso;
  final String timestampDisplay;
  final String? direction;
  final String? contactName;
  final String actor;
  final String? durationLabel;
  final String title;
  final String? body;
  final String? tag;
  final String? attachmentName;
  final bool readOnly;

  const CrmTimelineEntryModel({
    required this.id,
    required this.channel,
    required this.timestampIso,
    required this.timestampDisplay,
    this.direction,
    this.contactName,
    required this.actor,
    this.durationLabel,
    required this.title,
    this.body,
    this.tag,
    this.attachmentName,
    this.readOnly = false,
  });

  factory CrmTimelineEntryModel.fromJson(Map<String, dynamic> json) {
    return CrmTimelineEntryModel(
      id: json['id']?.toString() ?? '',
      channel: json['channel']?.toString() ?? 'note',
      timestampIso: json['timestamp_iso']?.toString() ?? '',
      timestampDisplay: json['timestamp_display']?.toString() ?? '',
      direction: json['direction']?.toString(),
      contactName: json['contact_name']?.toString(),
      actor: json['actor']?.toString() ?? '',
      durationLabel: json['duration_label']?.toString(),
      title: json['title']?.toString() ?? '',
      body: json['body']?.toString(),
      tag: json['tag']?.toString(),
      attachmentName: json['attachment_name']?.toString(),
      readOnly: json['read_only'] == true,
    );
  }
}

class CrmClientListItemModel {
  final String clientId;
  final String clientNumber;
  final String name;
  final String industry;
  final int dueFollowUpsCount;
  final String lastContactLabel;

  const CrmClientListItemModel({
    required this.clientId,
    required this.clientNumber,
    required this.name,
    required this.industry,
    required this.dueFollowUpsCount,
    required this.lastContactLabel,
  });

  factory CrmClientListItemModel.fromJson(Map<String, dynamic> json) {
    return CrmClientListItemModel(
      clientId: json['client_id']?.toString() ?? '',
      clientNumber: json['client_number']?.toString() ?? '',
      name: json['name']?.toString() ?? 'Client',
      industry: json['industry']?.toString() ?? 'General',
      dueFollowUpsCount: (json['due_followups_count'] as num?)?.toInt() ?? 0,
      lastContactLabel: json['last_contact_label']?.toString() ?? '—',
    );
  }
}

class CrmClientDetailModel {
  final String clientId;
  final String clientNumber;
  final String name;
  final String industry;
  final List<CrmContactModel> contacts;
  final List<CrmFollowUpModel> followUps;
  final List<CrmAppointmentModel> upcomingAppointments;
  final List<CrmAppointmentModel> pastAppointments;
  final List<CrmTimelineEntryModel> timeline;
  final int dueFollowUpsCount;

  const CrmClientDetailModel({
    required this.clientId,
    required this.clientNumber,
    required this.name,
    required this.industry,
    required this.contacts,
    required this.followUps,
    required this.upcomingAppointments,
    required this.pastAppointments,
    required this.timeline,
    required this.dueFollowUpsCount,
  });

  factory CrmClientDetailModel.fromJson(Map<String, dynamic> json) {
    final appts = json['appointments'] as Map<String, dynamic>? ?? {};
    return CrmClientDetailModel(
      clientId: json['client_id']?.toString() ?? '',
      clientNumber: json['client_number']?.toString() ?? '',
      name: json['name']?.toString() ?? 'Client',
      industry: json['industry']?.toString() ?? 'General',
      contacts: (json['contacts'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(CrmContactModel.fromJson)
          .toList(),
      followUps: (json['follow_ups'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(CrmFollowUpModel.fromJson)
          .toList(),
      upcomingAppointments: (appts['upcoming'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(CrmAppointmentModel.fromJson)
          .toList(),
      pastAppointments: (appts['past'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(CrmAppointmentModel.fromJson)
          .toList(),
      timeline: (json['timeline'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(CrmTimelineEntryModel.fromJson)
          .toList(),
      dueFollowUpsCount: (json['due_followups_count'] as num?)?.toInt() ?? 0,
    );
  }
}
