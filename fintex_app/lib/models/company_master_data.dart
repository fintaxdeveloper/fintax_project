class MasterChecklistItemDef {
  final String key;
  final bool isRequired;
  final bool isUploadOnly;
  final bool isSignature;
  final bool hasForm;

  const MasterChecklistItemDef({
    required this.key,
    required this.isRequired,
    this.isUploadOnly = false,
    this.isSignature = false,
    this.hasForm = false,
  });
}

class MasterDataItemRecord {
  final bool completed;
  final String source; // 'typed', 'document', 'fintax'
  final Map<String, String> values;
  final String? documentId;
  final String? filename;
  final String? updatedAt;

  const MasterDataItemRecord({
    this.completed = false,
    this.source = 'typed',
    this.values = const {},
    this.documentId,
    this.filename,
    this.updatedAt,
  });

  factory MasterDataItemRecord.fromJson(Map<String, dynamic> json) {
    final rawValues = json['values'];
    final vals = <String, String>{};
    if (rawValues is Map) {
      rawValues.forEach((k, v) {
        if (v != null) vals[k.toString()] = v.toString();
      });
    }
    return MasterDataItemRecord(
      completed: json['completed'] == true,
      source: (json['source'] ?? 'typed').toString(),
      values: vals,
      documentId: json['document_id']?.toString(),
      filename: json['filename']?.toString(),
      updatedAt: json['updated_at']?.toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'completed': completed,
        'source': source,
        'values': values,
        if (documentId != null) 'document_id': documentId,
        if (filename != null) 'filename': filename,
        if (updatedAt != null) 'updated_at': updatedAt,
      };

  MasterDataItemRecord copyWith({
    bool? completed,
    String? source,
    Map<String, String>? values,
    String? documentId,
    String? filename,
    String? updatedAt,
    bool clearDocument = false,
  }) {
    return MasterDataItemRecord(
      completed: completed ?? this.completed,
      source: source ?? this.source,
      values: values ?? Map<String, String>.from(this.values),
      documentId: clearDocument ? null : (documentId ?? this.documentId),
      filename: clearDocument ? null : (filename ?? this.filename),
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }
}

class PreviousAdviserData {
  final String firmName;
  final String address;
  final String phone;
  final String email;
  final String contactPerson;
  final bool authorizeAdviser;
  final String? documentId;
  final String? documentFilename;

  const PreviousAdviserData({
    this.firmName = '',
    this.address = '',
    this.phone = '',
    this.email = '',
    this.contactPerson = '',
    this.authorizeAdviser = true,
    this.documentId,
    this.documentFilename,
  });

  bool get isComplete =>
      firmName.trim().isNotEmpty &&
      address.trim().isNotEmpty &&
      phone.trim().isNotEmpty &&
      email.trim().isNotEmpty &&
      authorizeAdviser;

  factory PreviousAdviserData.fromJson(Map<String, dynamic> json) {
    return PreviousAdviserData(
      firmName: (json['firm_name'] ?? '').toString(),
      address: (json['address'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      email: (json['email'] ?? '').toString(),
      contactPerson: (json['contact_person'] ?? '').toString(),
      authorizeAdviser: json['authorize_adviser'] != false,
      documentId: json['document_id']?.toString(),
      documentFilename: json['document_filename']?.toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'firm_name': firmName,
        'address': address,
        'phone': phone,
        'email': email,
        'contact_person': contactPerson,
        'authorize_adviser': authorizeAdviser,
        if (documentId != null) 'document_id': documentId,
        if (documentFilename != null) 'document_filename': documentFilename,
      };

  PreviousAdviserData copyWith({
    String? firmName,
    String? address,
    String? phone,
    String? email,
    String? contactPerson,
    bool? authorizeAdviser,
    String? documentId,
    String? documentFilename,
  }) {
    return PreviousAdviserData(
      firmName: firmName ?? this.firmName,
      address: address ?? this.address,
      phone: phone ?? this.phone,
      email: email ?? this.email,
      contactPerson: contactPerson ?? this.contactPerson,
      authorizeAdviser: authorizeAdviser ?? this.authorizeAdviser,
      documentId: documentId ?? this.documentId,
      documentFilename: documentFilename ?? this.documentFilename,
    );
  }
}

class CompanyMasterData {
  final String clientId;
  final String legalForm; // 'Sole proprietorship' or 'GmbH / UG'
  final String situation; // 'newBusiness', 'existingNoAdvisor', 'existingSwitching'
  final bool hasEmployees;
  final PreviousAdviserData previousAdviser;
  final Map<String, MasterDataItemRecord> items;
  final String? signatureData;
  final String status; // 'DRAFT', 'SUBMITTED', 'VERIFIED'
  final String? submittedAt;
  final String? updatedAt;

  const CompanyMasterData({
    required this.clientId,
    this.legalForm = 'GmbH / UG',
    this.situation = 'existingSwitching',
    this.hasEmployees = false,
    this.previousAdviser = const PreviousAdviserData(),
    this.items = const {},
    this.signatureData,
    this.status = 'DRAFT',
    this.submittedAt,
    this.updatedAt,
  });

  static List<MasterChecklistItemDef> getVisibleChecklist(
    String legalForm,
    String situation,
    bool hasEmployees,
  ) {
    final isGmbh = legalForm == 'GmbH / UG';
    final isExisting = situation != 'newBusiness';

    final list = <MasterChecklistItemDef>[
      const MasterChecklistItemDef(key: 'company_info', isRequired: true, hasForm: true),
      const MasterChecklistItemDef(key: 'directors_id', isRequired: true, isUploadOnly: true),
    ];

    if (!isGmbh || isExisting) {
      list.add(const MasterChecklistItemDef(key: 'trade_registration', isRequired: true, isUploadOnly: true));
    }

    if (isGmbh) {
      list.add(const MasterChecklistItemDef(key: 'notary_documents', isRequired: true, isUploadOnly: true));
    }

    list.add(const MasterChecklistItemDef(key: 'bank_account', isRequired: true, hasForm: true));

    if (isGmbh) {
      list.add(MasterChecklistItemDef(
        key: 'shareholder_tax_ids',
        isRequired: isExisting,
        hasForm: true,
      ));
    }

    if (isExisting) {
      list.add(const MasterChecklistItemDef(key: 'tax_number', isRequired: true, hasForm: true));
    }

    if (hasEmployees && isExisting) {
      list.add(const MasterChecklistItemDef(key: 'employer_number', isRequired: false, hasForm: true));
      list.add(const MasterChecklistItemDef(key: 'bg_insurance', isRequired: false, hasForm: true));
    }

    list.add(const MasterChecklistItemDef(key: 'power_of_attorney', isRequired: true, isSignature: true));

    return list;
  }

  List<MasterChecklistItemDef> get visibleItems =>
      getVisibleChecklist(legalForm, situation, hasEmployees);

  List<MasterChecklistItemDef> get requiredItems =>
      visibleItems.where((i) => i.isRequired).toList();

  bool isItemCompleted(String key) {
    final rec = items[key];
    if (rec != null && rec.completed) return true;
    if (key == 'power_of_attorney' && signatureData != null && signatureData!.trim().isNotEmpty) {
      return true;
    }
    return false;
  }

  List<String> get missingRequiredKeys =>
      requiredItems.where((i) => !isItemCompleted(i.key)).map((i) => i.key).toList();

  int get totalRequiredCount => requiredItems.length;

  int get completedRequiredCount =>
      requiredItems.where((i) => isItemCompleted(i.key)).length;

  double get progressFraction =>
      totalRequiredCount > 0 ? completedRequiredCount / totalRequiredCount : 0.0;

  int get progressPercent => (progressFraction * 100).round().clamp(0, 100);

  bool get isComplete =>
      totalRequiredCount > 0 && completedRequiredCount >= totalRequiredCount;

  bool get isVerified => isComplete || status.toUpperCase() == 'VERIFIED';

  int get documentsCount {
    var count = 0;
    for (final item in items.values) {
      if ((item.documentId != null && item.documentId!.trim().isNotEmpty) ||
          (item.filename != null && item.filename!.trim().isNotEmpty)) {
        count += 1;
      }
    }
    if ((previousAdviser.documentId != null && previousAdviser.documentId!.trim().isNotEmpty) ||
        (previousAdviser.documentFilename != null && previousAdviser.documentFilename!.trim().isNotEmpty)) {
      count += 1;
    }
    return count;
  }

  factory CompanyMasterData.empty(String clientId, {String? defaultCompanyName}) {
    final initialItems = <String, MasterDataItemRecord>{};
    if (defaultCompanyName != null && defaultCompanyName.trim().isNotEmpty) {
      initialItems['company_info'] = MasterDataItemRecord(
        completed: false,
        source: 'fintax',
        values: {'company_name': defaultCompanyName.trim()},
      );
    }
    return CompanyMasterData(
      clientId: clientId,
      legalForm: 'GmbH / UG',
      situation: 'existingSwitching',
      hasEmployees: false,
      previousAdviser: const PreviousAdviserData(),
      items: initialItems,
      status: 'DRAFT',
    );
  }

  factory CompanyMasterData.fromJson(Map<String, dynamic> json) {
    final rawItems = json['checklist_items'] ?? json['items'];
    final itemsMap = <String, MasterDataItemRecord>{};
    if (rawItems is Map) {
      rawItems.forEach((k, v) {
        if (v is Map) {
          itemsMap[k.toString()] =
              MasterDataItemRecord.fromJson(Map<String, dynamic>.from(v));
        }
      });
    }
    final prevRaw = json['previous_adviser'];
    return CompanyMasterData(
      clientId: (json['client_id'] ?? '').toString(),
      legalForm: (json['legal_form'] ?? 'GmbH / UG').toString(),
      situation: (json['situation'] ?? 'existingSwitching').toString(),
      hasEmployees: json['has_employees'] == true,
      previousAdviser: prevRaw is Map
          ? PreviousAdviserData.fromJson(Map<String, dynamic>.from(prevRaw))
          : const PreviousAdviserData(),
      items: itemsMap,
      signatureData: json['signature_data']?.toString(),
      status: (json['status'] ?? 'DRAFT').toString().toUpperCase(),
      submittedAt: json['submitted_at']?.toString(),
      updatedAt: json['updated_at']?.toString(),
    );
  }

  Map<String, dynamic> toJson() => {
        'client_id': clientId,
        'legal_form': legalForm,
        'situation': situation,
        'has_employees': hasEmployees,
        'previous_adviser': previousAdviser.toJson(),
        'checklist_items': items.map((k, v) => MapEntry(k, v.toJson())),
        if (signatureData != null) 'signature_data': signatureData,
        'status': status,
      };

  CompanyMasterData copyWith({
    String? legalForm,
    String? situation,
    bool? hasEmployees,
    PreviousAdviserData? previousAdviser,
    Map<String, MasterDataItemRecord>? items,
    String? signatureData,
    bool clearSignature = false,
    String? status,
    String? submittedAt,
    String? updatedAt,
  }) {
    return CompanyMasterData(
      clientId: clientId,
      legalForm: legalForm ?? this.legalForm,
      situation: situation ?? this.situation,
      hasEmployees: hasEmployees ?? this.hasEmployees,
      previousAdviser: previousAdviser ?? this.previousAdviser,
      items: items ?? Map<String, MasterDataItemRecord>.from(this.items),
      signatureData: clearSignature ? null : (signatureData ?? this.signatureData),
      status: status ?? this.status,
      submittedAt: submittedAt ?? this.submittedAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }
}
