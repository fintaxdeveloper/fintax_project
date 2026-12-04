import '../../../../services/api_service.dart';
import '../models/master_records_model.dart';

class MasterRecordsRepository {
  Future<MasterRecordsModel> fetchMasterRecords(String clientId) async {
    final res = await ApiService.fetchCompanyMasterData(clientId: clientId);
    if (res == null) return MasterRecordsModel.empty();
    final completedCount = res.items.values.where((v) => v.completed).length;
    return MasterRecordsModel(
      companyName: res.previousAdviser.firmName.isNotEmpty ? res.previousAdviser.firmName : res.legalForm,
      legalForm: res.legalForm,
      status: res.status,
      uploadedItemsCount: completedCount,
    );
  }
}
