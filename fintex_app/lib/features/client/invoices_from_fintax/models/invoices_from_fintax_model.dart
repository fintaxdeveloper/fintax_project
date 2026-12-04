class InvoicesFromFintaxModel {
  final int totalCount;
  final int openCount;
  final double openAmount;

  const InvoicesFromFintaxModel({
    required this.totalCount,
    required this.openCount,
    required this.openAmount,
  });

  factory InvoicesFromFintaxModel.empty() => const InvoicesFromFintaxModel(
        totalCount: 0,
        openCount: 0,
        openAmount: 0.0,
      );
}
