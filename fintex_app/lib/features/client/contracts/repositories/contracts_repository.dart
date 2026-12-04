import '../../../../services/api_service.dart';
import '../models/contracts_model.dart';

class ContractsRepository {
  Future<ContractsModel> fetchSummary(String clientId) async {
    final summary = await ApiService.getContractsSummary(clientId: clientId);
    if (summary == null) return ContractsModel.empty();
    return ContractsModel(
      activeCount: summary.activeContractsCount,
      endedCount: summary.endedContractsCount,
      monthlyTotal: summary.runningCostsPerMonth,
    );
  }
}
