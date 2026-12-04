class ContractModel {
  final String id;
  final String clientId;
  final String title;
  final String category;
  final double amount;
  final String currency;
  final String rhythm; // 'monthly' | 'quarterly' | 'yearly'
  final String startDate;
  final String runsUntil;
  final String noticePeriod;
  final String cancelByDate;
  final String status; // 'active' | 'ended'
  final String? endedDate;
  final String bookkeepingStatus; // 'set_up' | 'being_set_up'
  final String? documentFilename;
  final String? documentPath;
  final String? notes;
  final double monthlyCostEquivalent;
  final int? daysUntilCancel;
  final bool noticeDeadlineSoon;
  final bool isUrgentCancel;
  final String? cancelBadgeLabelDe;
  final String? cancelBadgeLabelEn;

  ContractModel({
    required this.id,
    required this.clientId,
    required this.title,
    required this.category,
    required this.amount,
    required this.currency,
    required this.rhythm,
    required this.startDate,
    required this.runsUntil,
    required this.noticePeriod,
    required this.cancelByDate,
    required this.status,
    this.endedDate,
    required this.bookkeepingStatus,
    this.documentFilename,
    this.documentPath,
    this.notes,
    required this.monthlyCostEquivalent,
    this.daysUntilCancel,
    required this.noticeDeadlineSoon,
    required this.isUrgentCancel,
    this.cancelBadgeLabelDe,
    this.cancelBadgeLabelEn,
  });

  bool get isEnded => status == 'ended';
  bool get isBookkeepingSetUp => bookkeepingStatus == 'set_up';

  String getCancelBadge(bool isDe) {
    if (isDe && cancelBadgeLabelDe != null) return cancelBadgeLabelDe!;
    if (!isDe && cancelBadgeLabelEn != null) return cancelBadgeLabelEn!;
    if (cancelByDate.isNotEmpty) {
      return isDe ? 'Kündigen bis: $cancelByDate' : 'Cancel by: $cancelByDate';
    }
    return '';
  }

  String getRhythmLabel(bool isDe) {
    switch (rhythm) {
      case 'yearly':
        return isDe ? 'jährlich' : 'yearly';
      case 'quarterly':
        return isDe ? 'vierteljährlich' : 'quarterly';
      case 'monthly':
      default:
        return isDe ? 'monatlich' : 'monthly';
    }
  }

  String getFormattedAmount(bool isDe) {
    final formattedNum = amount.toStringAsFixed(2);
    return '$formattedNum € ${getRhythmLabel(isDe)}';
  }

  factory ContractModel.fromJson(Map<String, dynamic> json) {
    return ContractModel(
      id: json['id']?.toString() ?? '',
      clientId: json['client_id']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      category: json['category']?.toString() ?? 'Other',
      amount: (json['amount'] as num?)?.toDouble() ?? 0.0,
      currency: json['currency']?.toString() ?? 'EUR',
      rhythm: json['rhythm']?.toString() ?? 'monthly',
      startDate: json['start_date']?.toString() ?? '',
      runsUntil: json['runs_until']?.toString() ?? '',
      noticePeriod: json['notice_period']?.toString() ?? '',
      cancelByDate: json['cancel_by_date']?.toString() ?? '',
      status: json['status']?.toString() ?? 'active',
      endedDate: json['ended_date']?.toString(),
      bookkeepingStatus: json['bookkeeping_status']?.toString() ?? 'set_up',
      documentFilename: json['document_filename']?.toString(),
      documentPath: json['document_path']?.toString(),
      notes: json['notes']?.toString(),
      monthlyCostEquivalent: (json['monthly_cost_equivalent'] as num?)?.toDouble() ?? 0.0,
      daysUntilCancel: (json['days_until_cancel'] as num?)?.toInt(),
      noticeDeadlineSoon: json['notice_deadline_soon'] == true,
      isUrgentCancel: json['is_urgent_cancel'] == true,
      cancelBadgeLabelDe: json['cancel_badge_label_de']?.toString(),
      cancelBadgeLabelEn: json['cancel_badge_label_en']?.toString(),
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'client_id': clientId,
      'title': title,
      'category': category,
      'amount': amount,
      'currency': currency,
      'rhythm': rhythm,
      'start_date': startDate,
      'runs_until': runsUntil,
      'notice_period': noticePeriod,
      'cancel_by_date': cancelByDate,
      'status': status,
      'ended_date': endedDate,
      'bookkeeping_status': bookkeepingStatus,
      'document_filename': documentFilename,
      'document_path': documentPath,
      'notes': notes,
    };
  }
}

class ContractsSummary {
  final double runningCostsPerMonth;
  final int activeContractsCount;
  final int endedContractsCount;
  final int actionNeededCount;
  final List<ContractModel> actionNeeded;
  final List<ContractModel> activeContracts;
  final List<ContractModel> endedContracts;

  ContractsSummary({
    required this.runningCostsPerMonth,
    required this.activeContractsCount,
    required this.endedContractsCount,
    required this.actionNeededCount,
    required this.actionNeeded,
    required this.activeContracts,
    required this.endedContracts,
  });

  factory ContractsSummary.fromJson(Map<String, dynamic> json) {
    final actionList = (json['action_needed'] as List<dynamic>? ?? [])
        .map((e) => ContractModel.fromJson(e as Map<String, dynamic>))
        .toList();
    final activeList = (json['active_contracts'] as List<dynamic>? ?? [])
        .map((e) => ContractModel.fromJson(e as Map<String, dynamic>))
        .toList();
    final endedList = (json['ended_contracts'] as List<dynamic>? ?? [])
        .map((e) => ContractModel.fromJson(e as Map<String, dynamic>))
        .toList();

    return ContractsSummary(
      runningCostsPerMonth: (json['running_costs_per_month'] as num?)?.toDouble() ?? 0.0,
      activeContractsCount: (json['active_contracts_count'] as num?)?.toInt() ?? 0,
      endedContractsCount: (json['ended_contracts_count'] as num?)?.toInt() ?? 0,
      actionNeededCount: (json['action_needed_count'] as num?)?.toInt() ?? 0,
      actionNeeded: actionList,
      activeContracts: activeList,
      endedContracts: endedList,
    );
  }
}
