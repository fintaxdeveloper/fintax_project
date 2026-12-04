class ContractsModel {
  final int activeCount;
  final int endedCount;
  final double monthlyTotal;

  const ContractsModel({
    required this.activeCount,
    required this.endedCount,
    required this.monthlyTotal,
  });

  factory ContractsModel.empty() => const ContractsModel(
        activeCount: 0,
        endedCount: 0,
        monthlyTotal: 0.0,
      );
}
