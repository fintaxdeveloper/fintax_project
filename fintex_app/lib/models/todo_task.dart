enum TaskPriority { high, normal, low }

class TodoTask {
  final String id;
  final String title;
  final String? description;
  final String category;
  final String deadline;
  final TaskPriority priority;
  final String? assignedBy;
  bool isCompleted;

  TodoTask({
    required this.id,
    required this.title,
    this.description,
    required this.category,
    required this.deadline,
    this.priority = TaskPriority.normal,
    this.assignedBy,
    this.isCompleted = false,
  });

  String get urgencyLabel {
    switch (priority) {
      case TaskPriority.high:
        return 'DRINGEND';
      case TaskPriority.low:
        return 'NIEDRIG';
      default:
        return 'NORMAL';
    }
  }
}

class EmployeeHistoryEvent {
  final String date;
  final String event;
  final String type;
  final String? details;

  const EmployeeHistoryEvent({
    required this.date,
    required this.event,
    required this.type,
    this.details,
  });

  factory EmployeeHistoryEvent.fromJson(Map<String, dynamic> json) {
    return EmployeeHistoryEvent(
      date: (json['date'] ?? '').toString(),
      event: (json['event'] ?? '').toString(),
      type: (json['type'] ?? '').toString(),
      details: json['details']?.toString(),
    );
  }
}

class PayrollEmployee {
  final String id;
  final String clientId;
  final String name;
  final String firstName;
  final String lastName;
  final String? birthName;
  final String? birthDate;
  final String? birthPlace;
  final String? gender;
  final String? nationality;
  final String? street;
  final String? houseNumber;
  final String? postalCode;
  final String? city;
  final String? phone;
  final String? email;
  final bool hasSvNumber;
  final String? svNumber;
  final bool isStatutoryHealth;
  final String? healthFund;
  final String? taxId;
  final String? denomination;
  final bool hasChildren;
  final String? childName;
  final String? childBirthDate;
  final String? currentStatus;
  final String? otherJob;
  final String? otherEmployer;
  final String? otherMonthlyPay;
  final String? otherSince;
  final String? schoolEducation;
  final String? vocationalEducation;
  final String? accountHolder;
  final String? iban;
  final String? bic;
  final String startDate;
  final String? fixedTermUntil;
  final String position;
  final String? employmentType;
  final String? hoursPerWeek;
  final String? vacationDays;
  final String? payType;
  final String? wageAmount;
  final String? companyNumber;
  final String employeeId;
  final bool isActive;
  final String? leavingDate;
  final String onboardingStatus; // DRAFT, DATA_MISSING, IN_REVIEW, COMPLETE
  final int resumeStep;
  final String? startTime;
  final bool isImmediateNotification;
  final Map<String, String> documentSources;
  final List<EmployeeHistoryEvent> history;

  PayrollEmployee({
    required this.id,
    this.clientId = '',
    required this.name,
    String? firstName,
    String? lastName,
    this.birthName,
    this.birthDate,
    this.birthPlace,
    this.gender,
    this.nationality,
    this.street,
    this.houseNumber,
    this.postalCode,
    this.city,
    this.phone,
    this.email,
    this.hasSvNumber = false,
    this.svNumber,
    this.isStatutoryHealth = true,
    this.healthFund,
    this.taxId,
    this.denomination,
    this.hasChildren = false,
    this.childName,
    this.childBirthDate,
    this.currentStatus,
    this.otherJob,
    this.otherEmployer,
    this.otherMonthlyPay,
    this.otherSince,
    this.schoolEducation,
    this.vocationalEducation,
    this.accountHolder,
    this.iban,
    this.bic,
    required this.startDate,
    this.fixedTermUntil,
    required this.position,
    this.employmentType,
    this.hoursPerWeek,
    this.vacationDays,
    this.payType,
    this.wageAmount,
    this.companyNumber,
    required this.employeeId,
    this.isActive = true,
    this.leavingDate,
    this.onboardingStatus = 'IN_REVIEW',
    this.resumeStep = 1,
    this.startTime,
    this.isImmediateNotification = false,
    this.documentSources = const {},
    this.history = const [],
  })  : firstName = firstName ?? _splitFirst(name),
        lastName = lastName ?? _splitLast(name);

  static String _splitFirst(String full) {
    final parts = full.trim().split(RegExp(r'\s+'));
    return parts.isNotEmpty ? parts.first : '';
  }

  static String _splitLast(String full) {
    final parts = full.trim().split(RegExp(r'\s+'));
    return parts.length > 1 ? parts.sublist(1).join(' ') : '';
  }

  String get initials {
    final parts = name.trim().split(RegExp(r'\s+'));
    if (parts.length >= 2 && parts[0].isNotEmpty && parts[1].isNotEmpty) {
      return '${parts[0][0]}${parts[1][0]}'.toUpperCase();
    }
    return name.trim().isNotEmpty ? name.trim()[0].toUpperCase() : '?';
  }

  String get fullAddressLine {
    final parts = [
      if ((street ?? '').isNotEmpty) street!,
      if ((houseNumber ?? '').isNotEmpty) houseNumber!,
    ];
    return parts.isEmpty ? '—' : parts.join(' ');
  }

  String get subtitleSummary {
    final parts = [
      if (position.isNotEmpty) position,
      if ((employmentType ?? '').isNotEmpty) employmentType!,
    ];
    return parts.isEmpty ? 'Employee' : parts.join(' • ');
  }

  bool get isDraft => onboardingStatus.toUpperCase() == 'DRAFT';
  bool get isDataMissing => onboardingStatus.toUpperCase() == 'DATA_MISSING';
  bool get isInReview => onboardingStatus.toUpperCase() == 'IN_REVIEW';

  /// Midijob / Transition range (€603.01 – €2,000.00/month)
  bool get isTransitionRange {
    final raw = (wageAmount ?? '').replaceAll(',', '.').replaceAll(RegExp(r'[^0-9.]'), '');
    final wage = double.tryParse(raw);
    if (wage == null) return false;
    double monthly = wage;
    if (!(payType ?? '').toLowerCase().contains('month')) {
      final hrsRaw = (hoursPerWeek ?? '').replaceAll(',', '.').replaceAll(RegExp(r'[^0-9.]'), '');
      final hrs = double.tryParse(hrsRaw);
      if (hrs != null && hrs > 0 && wage < 100) {
        monthly = wage * hrs * 4.33;
      }
    }
    return monthly > 603.0 && monthly <= 2000.0;
  }

  String get monthlyApproxLabel {
    final raw = (wageAmount ?? '').replaceAll(',', '.').replaceAll(RegExp(r'[^0-9.]'), '');
    final wage = double.tryParse(raw);
    if (wage == null) return '—';
    if ((payType ?? '').toLowerCase().contains('month')) {
      return '${wage.toStringAsFixed(2)} €';
    }
    final hrsRaw = (hoursPerWeek ?? '').replaceAll(',', '.').replaceAll(RegExp(r'[^0-9.]'), '');
    final hrs = double.tryParse(hrsRaw);
    if (hrs != null && hrs > 0 && wage < 100) {
      final monthly = wage * hrs * 4.33;
      return '${monthly.toStringAsFixed(2)} €';
    }
    return '${wage.toStringAsFixed(2)} €';
  }

  factory PayrollEmployee.fromJson(Map<String, dynamic> json) {
    final first = (json['first_name'] ?? '').toString().trim();
    final last = (json['last_name'] ?? '').toString().trim();
    final combined = '$first $last'.trim();
    final displayName = combined.isNotEmpty
        ? combined
        : (json['employee_name'] ?? json['name'] ?? 'Employee').toString().trim();

    final rawHistory = json['history_json'];
    final historyList = <EmployeeHistoryEvent>[];
    if (rawHistory is List) {
      for (final item in rawHistory) {
        if (item is Map) {
          historyList.add(EmployeeHistoryEvent.fromJson(Map<String, dynamic>.from(item)));
        }
      }
    }

    final rawSources = json['document_sources'];
    final sourcesMap = <String, String>{};
    if (rawSources is Map) {
      rawSources.forEach((k, v) {
        if (v != null) sourcesMap[k.toString()] = v.toString();
      });
    }

    final statusStr = (json['status'] ?? 'ACTIVE').toString().toUpperCase();
    return PayrollEmployee(
      id: (json['id'] ?? '').toString(),
      clientId: (json['client_id'] ?? '').toString(),
      name: displayName,
      firstName: first.isNotEmpty ? first : _splitFirst(displayName),
      lastName: last.isNotEmpty ? last : _splitLast(displayName),
      birthName: json['birth_name']?.toString(),
      birthDate: json['birth_date']?.toString(),
      birthPlace: json['birth_place']?.toString(),
      gender: json['gender']?.toString(),
      nationality: json['nationality']?.toString(),
      street: json['street']?.toString(),
      houseNumber: json['house_number']?.toString(),
      postalCode: json['postal_code']?.toString(),
      city: json['city']?.toString(),
      phone: json['phone']?.toString(),
      email: json['email']?.toString(),
      hasSvNumber: json['has_sv_number'] == true,
      svNumber: json['sv_number']?.toString(),
      isStatutoryHealth: json['is_statutory_health'] != false,
      healthFund: json['health_fund']?.toString(),
      taxId: json['tax_id']?.toString(),
      denomination: json['denomination']?.toString(),
      hasChildren: json['has_children'] == true,
      childName: json['child_name']?.toString(),
      childBirthDate: json['child_birth_date']?.toString(),
      currentStatus: json['current_status']?.toString(),
      otherJob: json['other_job']?.toString(),
      otherEmployer: json['other_employer']?.toString(),
      otherMonthlyPay: json['other_monthly_pay']?.toString(),
      otherSince: json['other_since']?.toString(),
      schoolEducation: json['school_education']?.toString(),
      vocationalEducation: json['vocational_education']?.toString(),
      accountHolder: json['account_holder']?.toString(),
      iban: json['iban']?.toString(),
      bic: json['bic']?.toString(),
      startDate: (json['start_date'] ?? '').toString(),
      fixedTermUntil: json['fixed_term_until']?.toString(),
      position: (json['job_title'] ?? json['position'] ?? 'Employee').toString(),
      employmentType: json['employment_type']?.toString(),
      hoursPerWeek: json['hours_per_week']?.toString(),
      vacationDays: json['vacation_days']?.toString(),
      payType: json['pay_type']?.toString(),
      wageAmount: json['wage_amount']?.toString(),
      companyNumber: json['company_number']?.toString(),
      employeeId: (json['employee_code'] ?? json['employee_id'] ?? '').toString(),
      isActive: statusStr != 'LEFT' && statusStr != 'INACTIVE',
      leavingDate: json['leaving_date']?.toString(),
      onboardingStatus: (json['onboarding_status'] ?? 'IN_REVIEW').toString().toUpperCase(),
      resumeStep: (json['resume_step'] is num) ? (json['resume_step'] as num).toInt() : 1,
      startTime: json['start_time']?.toString(),
      isImmediateNotification: json['is_immediate_notification'] == true,
      documentSources: sourcesMap,
      history: historyList,
    );
  }
}
