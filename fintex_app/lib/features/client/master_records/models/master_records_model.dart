class MasterRecordsModel {
  final String companyName;
  final String legalForm;
  final String status;
  final int uploadedItemsCount;

  const MasterRecordsModel({
    required this.companyName,
    required this.legalForm,
    required this.status,
    required this.uploadedItemsCount,
  });

  factory MasterRecordsModel.empty() => const MasterRecordsModel(
        companyName: '',
        legalForm: '',
        status: 'DRAFT',
        uploadedItemsCount: 0,
      );
}
