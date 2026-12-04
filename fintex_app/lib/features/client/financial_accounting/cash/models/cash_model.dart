class CashModel {
  final int month;
  final int year;
  final double closingBalance;
  final int entriesCount;
  final bool hasNegativeCash;

  const CashModel({
    required this.month,
    required this.year,
    required this.closingBalance,
    required this.entriesCount,
    required this.hasNegativeCash,
  });

  factory CashModel.empty() => CashModel(
        month: DateTime.now().month,
        year: DateTime.now().year,
        closingBalance: 0.0,
        entriesCount: 0,
        hasNegativeCash: false,
      );
}
