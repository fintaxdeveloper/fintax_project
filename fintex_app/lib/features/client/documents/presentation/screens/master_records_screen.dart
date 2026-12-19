import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../localization.dart';
import '../../../../../models/company_master_data.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';
import '../widgets/action_needed_card.dart';
import 'company_details_view_screen.dart';

class MasterRecordsScreen extends StatefulWidget {
  final UserModel user;
  const MasterRecordsScreen({super.key, required this.user});

  @override
  State<MasterRecordsScreen> createState() => _MasterRecordsScreenState();
}

class _MasterRecordsScreenState extends State<MasterRecordsScreen> {
  final ImagePicker _picker = ImagePicker();
  final ScrollController _scrollController = ScrollController();

  late CompanyMasterData _masterData;
  bool _loading = true;
  bool _savingDraft = false;
  bool _submitting = false;
  bool _actionDropdownOpen = false;
  String? _uploadingItemKey;

  /// Open question from FinTax ("Ask client" in admin) – shown as alert card on top.
  Map<String, dynamic>? _fintaxQuery;

  final Map<String, GlobalKey> _itemKeys = {
    'previous_adviser': GlobalKey(),
    'company_info': GlobalKey(),
    'directors_id': GlobalKey(),
    'trade_registration': GlobalKey(),
    'notary_documents': GlobalKey(),
    'bank_account': GlobalKey(),
    'shareholder_tax_ids': GlobalKey(),
    'tax_number': GlobalKey(),
    'employer_number': GlobalKey(),
    'bg_insurance': GlobalKey(),
    'power_of_attorney': GlobalKey(),
  };

  final Map<String, bool> _expandedForms = {};

  // Form controllers
  final _companyNameCtrl = TextEditingController();
  final _addressCtrl = TextEditingController();
  String _industry = 'Restaurant / hotel';

  final _ibanCtrl = TextEditingController();
  final _accountHolderCtrl = TextEditingController();

  final _taxIdCtrl = TextEditingController();
  final _taxNoCtrl = TextEditingController();
  final _taxOfficeCtrl = TextEditingController();
  final _employerNoCtrl = TextEditingController();

  final _bgNameCtrl = TextEditingController();
  final _bgNoCtrl = TextEditingController();
  final _bgPinCtrl = TextEditingController();

  // Previous adviser controllers
  final _firmNameCtrl = TextEditingController();
  final _prevAddressCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _contactPersonCtrl = TextEditingController();

  static const _industryOptions = [
    'Restaurant / hotel',
    'Retail / trade',
    'Automotive / car dealer',
    'Construction / craft',
    'Services',
    'IT / Consulting',
  ];

  @override
  void initState() {
    super.initState();
    _masterData = CompanyMasterData.empty(
      widget.user.id,
      defaultCompanyName: _defaultCompanyName(),
    );
    _syncControllersFromMasterData(_masterData);
    _loadMasterData();
  }

  String _defaultCompanyName() {
    if (widget.user.companyName != null &&
        widget.user.companyName!.trim().isNotEmpty) {
      return widget.user.companyName!.trim();
    }
    if (widget.user.name.trim().isNotEmpty &&
        widget.user.name.trim() != 'Mandant') {
      return widget.user.name.trim();
    }
    return '';
  }

  Future<void> _loadMasterData() async {
    setState(() => _loading = true);
    final remote = await ApiService.fetchCompanyMasterData(
      clientId: widget.user.id,
    );
    final query = await ApiService.fetchCompanyDetailsQuery(clientId: widget.user.id);
    if (!mounted) return;
    setState(() {
      _fintaxQuery = query;
      if (remote != null) {
        _masterData = remote;
        _syncControllersFromMasterData(remote);
      }
      _loading = false;
    });
  }

  void _syncControllersFromMasterData(CompanyMasterData data) {
    final compVals = data.items['company_info']?.values ?? {};
    _companyNameCtrl.text = compVals['company_name']?.trim().isNotEmpty == true
        ? compVals['company_name']!
        : _defaultCompanyName();
    _addressCtrl.text = compVals['address'] ?? '';
    final ind = compVals['industry']?.trim() ?? '';
    _industry = _industryOptions.contains(ind) ? ind : 'Restaurant / hotel';

    final bankVals = data.items['bank_account']?.values ?? {};
    _ibanCtrl.text = bankVals['iban'] ?? '';
    _accountHolderCtrl.text =
        bankVals['account_holder'] ?? bankVals['bank_name'] ?? '';

    final taxIdVals = data.items['shareholder_tax_ids']?.values ?? {};
    _taxIdCtrl.text = taxIdVals['tax_id'] ?? '';

    final taxNoVals = data.items['tax_number']?.values ?? {};
    _taxNoCtrl.text = taxNoVals['tax_number'] ?? '';
    _taxOfficeCtrl.text = taxNoVals['tax_office'] ?? '';

    final empVals = data.items['employer_number']?.values ?? {};
    _employerNoCtrl.text = empVals['employer_number'] ?? '';

    final bgVals = data.items['bg_insurance']?.values ?? {};
    _bgNameCtrl.text = bgVals['bg_name'] ?? '';
    _bgNoCtrl.text = bgVals['bg_number'] ?? '';
    _bgPinCtrl.text = bgVals['bg_pin'] ?? '';

    _firmNameCtrl.text = data.previousAdviser.firmName;
    _prevAddressCtrl.text = data.previousAdviser.address;
    _phoneCtrl.text = data.previousAdviser.phone;
    _emailCtrl.text = data.previousAdviser.email;
    _contactPersonCtrl.text = data.previousAdviser.contactPerson;
  }

  void _applyExtractedToControllers(
    String itemKey,
    Map<String, String> extracted,
  ) {
    if (extracted.isEmpty) return;
    if (itemKey == 'company_info') {
      if ((extracted['company_name'] ?? '').isNotEmpty) {
        _companyNameCtrl.text = extracted['company_name']!;
      }
      if ((extracted['address'] ?? '').isNotEmpty) {
        _addressCtrl.text = extracted['address']!;
      }
    } else if (itemKey == 'bank_account') {
      if ((extracted['iban'] ?? '').isNotEmpty) {
        _ibanCtrl.text = extracted['iban']!;
      }
      if (_accountHolderCtrl.text.trim().isEmpty &&
          (extracted['bank_name'] ?? '').isNotEmpty) {
        _accountHolderCtrl.text = extracted['bank_name']!;
      }
    } else if (itemKey == 'tax_number') {
      if ((extracted['tax_number'] ?? '').isNotEmpty) {
        _taxNoCtrl.text = extracted['tax_number']!;
      }
      if ((extracted['tax_office'] ?? '').isNotEmpty) {
        _taxOfficeCtrl.text = extracted['tax_office']!;
      }
    } else if (itemKey == 'shareholder_tax_ids') {
      if ((extracted['tax_id'] ?? '').isNotEmpty) {
        _taxIdCtrl.text = extracted['tax_id']!;
      }
    } else if (itemKey == 'employer_number') {
      if ((extracted['employer_number'] ?? '').isNotEmpty) {
        _employerNoCtrl.text = extracted['employer_number']!;
      }
    } else if (itemKey == 'bg_insurance') {
      if ((extracted['bg_name'] ?? '').isNotEmpty) {
        _bgNameCtrl.text = extracted['bg_name']!;
      }
      if ((extracted['bg_number'] ?? '').isNotEmpty) {
        _bgNoCtrl.text = extracted['bg_number']!;
      }
      if ((extracted['bg_pin'] ?? '').isNotEmpty) {
        _bgPinCtrl.text = extracted['bg_pin']!;
      }
    } else if (itemKey == 'previous_adviser') {
      if ((extracted['email'] ?? '').isNotEmpty &&
          _emailCtrl.text.trim().isEmpty) {
        _emailCtrl.text = extracted['email']!;
      }
      if ((extracted['phone'] ?? '').isNotEmpty &&
          _phoneCtrl.text.trim().isEmpty) {
        _phoneCtrl.text = extracted['phone']!;
      }
    }
  }

  CompanyMasterData _buildCurrentMasterData() {
    final items = Map<String, MasterDataItemRecord>.from(_masterData.items);

    void mergeItemValues(String key, Map<String, String> values) {
      final existing = items[key] ?? const MasterDataItemRecord();
      final merged = Map<String, String>.from(existing.values)..addAll(values);
      items[key] = existing.copyWith(values: merged);
    }

    mergeItemValues('company_info', {
      'company_name': _companyNameCtrl.text.trim(),
      'address': _addressCtrl.text.trim(),
      'industry': _industry,
    });
    mergeItemValues('bank_account', {
      'iban': _ibanCtrl.text.trim(),
      'account_holder': _accountHolderCtrl.text.trim(),
    });
    mergeItemValues('shareholder_tax_ids', {
      'tax_id': _taxIdCtrl.text.trim(),
    });
    mergeItemValues('tax_number', {
      'tax_number': _taxNoCtrl.text.trim(),
      'tax_office': _taxOfficeCtrl.text.trim(),
    });
    mergeItemValues('employer_number', {
      'employer_number': _employerNoCtrl.text.trim(),
    });
    mergeItemValues('bg_insurance', {
      'bg_name': _bgNameCtrl.text.trim(),
      'bg_number': _bgNoCtrl.text.trim(),
      'bg_pin': _bgPinCtrl.text.trim(),
    });

    final prevAdviser = _masterData.previousAdviser.copyWith(
      firmName: _firmNameCtrl.text.trim(),
      address: _prevAddressCtrl.text.trim(),
      phone: _phoneCtrl.text.trim(),
      email: _emailCtrl.text.trim(),
      contactPerson: _contactPersonCtrl.text.trim(),
    );

    return _masterData.copyWith(
      previousAdviser: prevAdviser,
      items: items,
    );
  }

  @override
  void dispose() {
    _scrollController.dispose();
    _companyNameCtrl.dispose();
    _addressCtrl.dispose();
    _ibanCtrl.dispose();
    _accountHolderCtrl.dispose();
    _taxIdCtrl.dispose();
    _taxNoCtrl.dispose();
    _taxOfficeCtrl.dispose();
    _employerNoCtrl.dispose();
    _bgNameCtrl.dispose();
    _bgNoCtrl.dispose();
    _bgPinCtrl.dispose();
    _firmNameCtrl.dispose();
    _prevAddressCtrl.dispose();
    _phoneCtrl.dispose();
    _emailCtrl.dispose();
    _contactPersonCtrl.dispose();
    super.dispose();
  }

  void _toggleForm(String key) {
    setState(() {
      _expandedForms[key] = !(_expandedForms[key] ?? false);
    });
  }

  Future<void> _scrollToKey(String key, {bool expandForm = false}) async {
    if (expandForm && key != 'previous_adviser') {
      setState(() => _expandedForms[key] = true);
    }
    final targetContext = _itemKeys[key]?.currentContext;
    if (targetContext != null) {
      await Scrollable.ensureVisible(
        targetContext,
        duration: const Duration(milliseconds: 420),
        curve: Curves.easeInOut,
        alignment: 0.15,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // REAL CAMERA / GALLERY / FILE PICKER UPLOAD FLOW
  // ---------------------------------------------------------------------------
  Future<void> _showUploadSourceSheet(String itemKey, String title) async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: AppColors.borderStrong,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Text(
                AppTranslations.translate('selectUploadSource'),
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 18,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                title.replaceAll(' *', ''),
                style: const TextStyle(
                  color: AppColors.textSecondary,
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 16),
              _uploadOptionTile(
                icon: Icons.camera_alt_rounded,
                iconBg: AppColors.emeraldBox,
                iconColor: AppColors.emeraldIcon,
                label: AppTranslations.translate('takePhotoCamera'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadImage(itemKey, title, ImageSource.camera);
                },
              ),
              const SizedBox(height: 10),
              _uploadOptionTile(
                icon: Icons.photo_library_rounded,
                iconBg: AppColors.blueBox,
                iconColor: AppColors.blueIcon,
                label: AppTranslations.translate('chooseFromGallery'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadImage(itemKey, title, ImageSource.gallery);
                },
              ),
              const SizedBox(height: 10),
              _uploadOptionTile(
                icon: Icons.picture_as_pdf_rounded,
                iconBg: AppColors.purpleBox,
                iconColor: AppColors.purpleIcon,
                label: AppTranslations.translate('choosePdfFile'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadFile(itemKey, title);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _uploadOptionTile({
    required IconData icon,
    required Color iconBg,
    required Color iconColor,
    required String label,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        decoration: BoxDecoration(
          color: AppColors.background,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: AppColors.border),
        ),
        child: Row(
          children: [
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(
                color: iconBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: iconColor, size: 22),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Text(
                label,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            const Icon(
              Icons.chevron_right_rounded,
              color: AppColors.textTertiary,
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _pickAndUploadImage(
    String itemKey,
    String title,
    ImageSource source,
  ) async {
    try {
      final XFile? picked = await _picker.pickImage(
        source: source,
        imageQuality: 88,
      );
      if (picked == null) return;
      final bytes = await picked.readAsBytes();
      await _uploadBytes(
        itemKey: itemKey,
        title: title,
        bytes: bytes,
        filename: picked.name.isNotEmpty
            ? picked.name
            : '${itemKey}_${DateTime.now().millisecondsSinceEpoch}.jpg',
      );
    } on PlatformException catch (e) {
      if (!mounted) return;
      final code = e.code.toLowerCase();
      if (code.contains('camera') || code.contains('permission') || code.contains('denied')) {
        AppSnackbar.error(
          context,
          AppTranslations.translate('cameraPermissionDenied'),
        );
      } else {
        AppSnackbar.error(context, e.message ?? AppTranslations.translate('uploadFailed'));
      }
    } catch (e) {
      if (!mounted) return;
      AppSnackbar.error(context, '${AppTranslations.translate('uploadFailed')} ($e)');
    }
  }

  Future<void> _pickAndUploadFile(String itemKey, String title) async {
    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
        withData: true,
      );
      if (result == null || result.files.isEmpty) return;
      final pf = result.files.first;
      var bytes = pf.bytes;
      if (bytes == null && pf.path != null && pf.path!.isNotEmpty) {
        bytes = await File(pf.path!).readAsBytes();
      }
      if (bytes == null || bytes.isEmpty) return;
      await _uploadBytes(
        itemKey: itemKey,
        title: title,
        bytes: bytes,
        filename: pf.name,
      );
    } on PlatformException catch (e) {
      if (!mounted) return;
      AppSnackbar.error(context, e.message ?? AppTranslations.translate('uploadFailed'));
    } catch (e) {
      if (!mounted) return;
      AppSnackbar.error(context, '${AppTranslations.translate('uploadFailed')} ($e)');
    }
  }

  Future<void> _uploadBytes({
    required String itemKey,
    required String title,
    required List<int> bytes,
    required String filename,
  }) async {
    setState(() => _uploadingItemKey = itemKey);

    // Ensure current typed form selections are saved before item upload
    final currentDraft = _buildCurrentMasterData();
    await ApiService.saveCompanyMasterDataDraft(currentDraft);

    final res = await ApiService.uploadMasterDataItem(
      clientId: widget.user.id,
      itemKey: itemKey,
      bytes: bytes,
      filename: filename,
    );

    if (!mounted) return;
    setState(() => _uploadingItemKey = null);

    if (res['success'] == true) {
      final remote = res['masterData'] as CompanyMasterData?;
      final extracted = (res['extracted'] is Map<String, String>)
          ? res['extracted'] as Map<String, String>
          : <String, String>{};

      setState(() {
        if (remote != null) {
          _masterData = remote;
          _syncControllersFromMasterData(remote);
        }
        _applyExtractedToControllers(itemKey, extracted);
        _expandedForms[itemKey] = false;
      });
      AppSnackbar.success(
        context,
        AppTranslations.translate('mrDocUploaded')
            .replaceAll('{title}', title.replaceAll(' *', '')),
      );
    } else {
      AppSnackbar.error(
        context,
        (res['error'] ?? AppTranslations.translate('uploadFailed')).toString(),
      );
    }
  }

  // ---------------------------------------------------------------------------
  // ITEM FORM APPLY / REMOVE / SIGN
  // ---------------------------------------------------------------------------
  bool _validateFormForKey(String key) {
    switch (key) {
      case 'company_info':
        return _companyNameCtrl.text.trim().isNotEmpty &&
            _addressCtrl.text.trim().isNotEmpty;
      case 'bank_account':
        return _ibanCtrl.text.trim().replaceAll(' ', '').length >= 8;
      case 'shareholder_tax_ids':
        return _taxIdCtrl.text.trim().isNotEmpty;
      case 'tax_number':
        return _taxNoCtrl.text.trim().isNotEmpty &&
            _taxOfficeCtrl.text.trim().isNotEmpty;
      case 'employer_number':
        return _employerNoCtrl.text.trim().isNotEmpty;
      case 'bg_insurance':
        return _bgNameCtrl.text.trim().isNotEmpty &&
            _bgNoCtrl.text.trim().isNotEmpty;
      default:
        return true;
    }
  }

  Future<void> _handleApply(String key) async {
    if (!_validateFormForKey(key)) {
      AppSnackbar.warning(context, AppTranslations.translate('errFillRequired'));
      return;
    }

    final snapshot = _buildCurrentMasterData();
    final updatedItems = Map<String, MasterDataItemRecord>.from(snapshot.items);
    final prev = updatedItems[key] ?? const MasterDataItemRecord();
    updatedItems[key] = prev.copyWith(
      completed: true,
      source: 'typed',
      updatedAt: DateTime.now().toIso8601String(),
    );

    final nextData = snapshot.copyWith(items: updatedItems);
    setState(() {
      _masterData = nextData;
      _expandedForms[key] = false;
    });

    final res = await ApiService.saveCompanyMasterDataDraft(nextData);
    if (!mounted) return;
    if (res['success'] == true && res['masterData'] is CompanyMasterData) {
      setState(() {
        _masterData = res['masterData'] as CompanyMasterData;
      });
    }
    AppSnackbar.success(context, AppTranslations.translate('mrSavedSuccess'));
  }

  Future<void> _handleRemove(String key) async {
    final res = await ApiService.removeMasterDataItem(
      clientId: widget.user.id,
      itemKey: key,
    );
    if (!mounted) return;
    if (res['success'] == true && res['masterData'] is CompanyMasterData) {
      setState(() {
        _masterData = res['masterData'] as CompanyMasterData;
        _syncControllersFromMasterData(_masterData);
      });
    } else {
      final items = Map<String, MasterDataItemRecord>.from(_masterData.items);
      items[key] = const MasterDataItemRecord(completed: false);
      setState(() {
        _masterData = _masterData.copyWith(
          items: items,
          clearSignature: key == 'power_of_attorney',
          status: 'DRAFT',
        );
      });
    }
    AppSnackbar.success(context, AppTranslations.translate('mrEntryRemoved'));
  }

  Future<void> _openSignaturePadDialog() async {
    final signatureData = await showDialog<String>(
      context: context,
      barrierDismissible: false,
      builder: (_) => _SignaturePadDialog(
        signerName: widget.user.name,
      ),
    );
    if (signatureData == null || signatureData.isEmpty || !mounted) return;

    // Save current draft fields first
    await ApiService.saveCompanyMasterDataDraft(_buildCurrentMasterData());

    final res = await ApiService.signMasterDataPoa(
      clientId: widget.user.id,
      signatureData: signatureData,
      signerName: widget.user.name,
    );
    if (!mounted) return;

    if (res['success'] == true && res['masterData'] is CompanyMasterData) {
      setState(() {
        _masterData = res['masterData'] as CompanyMasterData;
      });
      AppSnackbar.success(context, AppTranslations.translate('mrSignedSuccess'));
    } else {
      AppSnackbar.error(
        context,
        (res['error'] ?? AppTranslations.translate('uploadFailed')).toString(),
      );
    }
  }

  // ---------------------------------------------------------------------------
  // SAVE DRAFT & SUBMIT TO FINTAX
  // ---------------------------------------------------------------------------
  Future<void> _saveDraft({bool silent = false}) async {
    setState(() => _savingDraft = true);
    final payload = _buildCurrentMasterData().copyWith(status: 'DRAFT');
    final res = await ApiService.saveCompanyMasterDataDraft(payload);
    if (!mounted) return;
    setState(() => _savingDraft = false);

    if (res['success'] == true) {
      if (res['masterData'] is CompanyMasterData) {
        setState(() => _masterData = res['masterData'] as CompanyMasterData);
      }
      if (!silent) {
        AppSnackbar.success(context, AppTranslations.translate('mrDraftSaved'));
      }
    } else if (!silent) {
      AppSnackbar.error(
        context,
        (res['error'] ?? AppTranslations.translate('connectionError')).toString(),
      );
    }
  }

  Future<void> _submitToFinTax() async {
    final current = _buildCurrentMasterData();
    final missing = current.missingRequiredKeys;
    final needsPrevAdviser = current.situation == 'existingSwitching' &&
        !current.previousAdviser.isComplete;

    if (missing.isNotEmpty || needsPrevAdviser) {
      final missingCount = missing.length + (needsPrevAdviser ? 1 : 0);
      AppSnackbar.warning(
        context,
        AppTranslations.translate('missingRequiredItemsMsg')
            .replaceAll('{count}', '$missingCount'),
      );
      if (needsPrevAdviser) {
        await _scrollToKey('previous_adviser');
      } else if (missing.isNotEmpty) {
        await _scrollToKey(missing.first, expandForm: true);
      }
      return;
    }

    setState(() => _submitting = true);
    final res = await ApiService.submitCompanyMasterData(current);
    if (!mounted) return;
    setState(() => _submitting = false);

    if (res['success'] == true) {
      if (res['masterData'] is CompanyMasterData) {
        setState(() => _masterData = res['masterData'] as CompanyMasterData);
      }
      AppSnackbar.success(context, AppTranslations.translate('mrSentToFinTax'));
      Navigator.pop(context, true);
    } else {
      AppSnackbar.error(
        context,
        (res['error'] ?? AppTranslations.translate('connectionError')).toString(),
      );
    }
  }

  // ---------------------------------------------------------------------------
  // ITEM TEXTS & METADATA HELPERS
  // ---------------------------------------------------------------------------
  String _itemTitle(String key, bool isRequired) {
    String base;
    switch (key) {
      case 'company_info':
        base = AppTranslations.translate('companyInfo');
        break;
      case 'directors_id':
        base = AppTranslations.translate('idManagingDirectors');
        break;
      case 'trade_registration':
        base = AppTranslations.translate('mrItemTradeRegTitle');
        break;
      case 'notary_documents':
        base = AppTranslations.translate('notaryDocs');
        break;
      case 'bank_account':
        base = AppTranslations.translate('businessBank');
        break;
      case 'shareholder_tax_ids':
        base = AppTranslations.translate('shareholderTaxIds');
        break;
      case 'tax_number':
        base = AppTranslations.translate('mrItemTaxNoTitle');
        break;
      case 'employer_number':
        base = AppTranslations.translate('mrItemEmployerNoTitle');
        break;
      case 'bg_insurance':
        base = AppTranslations.translate('mrItemBgTitle');
        break;
      case 'power_of_attorney':
        base = AppTranslations.translate('powerOfAttorney');
        break;
      default:
        base = key;
    }
    return isRequired ? '$base *' : base;
  }

  String _itemSubtitle(String key) {
    switch (key) {
      case 'company_info':
        return AppTranslations.translate('mrItemCompanyInfoSub');
      case 'directors_id':
        return AppTranslations.translate('mrItemDirectorIdSub');
      case 'trade_registration':
        return AppTranslations.translate('mrItemTradeRegSub');
      case 'notary_documents':
        return AppTranslations.translate('mrItemNotarySub');
      case 'bank_account':
        return AppTranslations.translate('mrItemBankSub');
      case 'shareholder_tax_ids':
        return AppTranslations.translate('mrItemTaxIdSub');
      case 'tax_number':
        return AppTranslations.translate('mrItemTaxNoSub');
      case 'employer_number':
        return AppTranslations.translate('mrItemEmployerNoSub');
      case 'bg_insurance':
        return AppTranslations.translate('mrItemBgSub');
      case 'power_of_attorney':
        return AppTranslations.translate('mrItemPoaSub');
      default:
        return '';
    }
  }

  String _sourceLabel(String source) {
    switch (source) {
      case 'document':
        return AppTranslations.translate('sourceFromDoc');
      case 'fintax':
        return AppTranslations.translate('sourceByFinTax');
      default:
        return AppTranslations.translate('sourceByYou');
    }
  }

  String? _enteredSummaryFor(String key, MasterDataItemRecord? rec, bool isDe) {
    if (rec == null || !rec.completed) return null;
    final prefix = isDe ? 'Erfasst' : 'Entered';
    switch (key) {
      case 'company_info':
        final parts = [
          _companyNameCtrl.text.trim(),
          _addressCtrl.text.trim(),
          _industry,
        ].where((s) => s.isNotEmpty).toList();
        return parts.isEmpty ? rec.filename : '$prefix: ${parts.join(', ')}';
      case 'bank_account':
        final parts = [
          _ibanCtrl.text.trim(),
          _accountHolderCtrl.text.trim(),
        ].where((s) => s.isNotEmpty).toList();
        return parts.isEmpty
            ? (rec.filename != null ? '✓ ${rec.filename}' : null)
            : '$prefix: ${parts.join(' • ')}';
      case 'shareholder_tax_ids':
        final v = _taxIdCtrl.text.trim();
        return v.isEmpty ? rec.filename : '$prefix: $v';
      case 'tax_number':
        final parts = [
          _taxNoCtrl.text.trim(),
          _taxOfficeCtrl.text.trim(),
        ].where((s) => s.isNotEmpty).toList();
        return parts.isEmpty ? rec.filename : '$prefix: ${parts.join(', ')}';
      case 'employer_number':
        final v = _employerNoCtrl.text.trim();
        return v.isEmpty ? rec.filename : '$prefix: $v';
      case 'bg_insurance':
        final parts = [
          _bgNameCtrl.text.trim(),
          _bgNoCtrl.text.trim(),
          if (_bgPinCtrl.text.trim().isNotEmpty) 'PIN ${_bgPinCtrl.text.trim()}',
        ].where((s) => s.isNotEmpty).toList();
        return parts.isEmpty ? rec.filename : '$prefix: ${parts.join(', ')}';
      default:
        return rec.filename;
    }
  }

  // ---------------------------------------------------------------------------
  // BUILD
  // ---------------------------------------------------------------------------
  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final current = _buildCurrentMasterData();
        final visibleItems = current.visibleItems;
        final completedRequired = current.completedRequiredCount;
        final totalRequired = current.totalRequiredCount;
        final missingKeys = current.missingRequiredKeys;
        final needsPrevAdviser = current.situation == 'existingSwitching' &&
            !current.previousAdviser.isComplete;
        final actionCount = missingKeys.length + (needsPrevAdviser ? 1 : 0);

        final progressFraction = current.progressFraction;
        final progressPercent = current.progressPercent;
        final isComplete = current.isComplete;
        final isDraft = current.status != 'VERIFIED' && !isComplete;

        final ringColor =
            isComplete ? const Color(0xFF10B981) : const Color(0xFFFACC15);
        final cardBorderColor =
            isComplete ? const Color(0xFF10B981) : const Color(0xFFF59E0B);

        final displayCompanyName = _companyNameCtrl.text.trim().isNotEmpty
            ? _companyNameCtrl.text.trim()
            : (_defaultCompanyName().isNotEmpty
                ? _defaultCompanyName()
                : AppTranslations.translate('yourCompanyProfile'));

        final legalFormDisplay = current.legalForm == 'GmbH / UG'
            ? 'GmbH / UG'
            : AppTranslations.translate('soleProprietorship');

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                // Top Header
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: () => Navigator.pop(context),
                        child: Container(
                          width: 42,
                          height: 42,
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(13),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(
                            Icons.arrow_back_rounded,
                            color: AppColors.textPrimary,
                            size: 20,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          AppTranslations.translate('companyDetails'),
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                      // Quick language toggle pill
                      Container(
                        padding: const EdgeInsets.all(3),
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: ['de', 'en'].map((code) {
                            final active = lang == code;
                            return GestureDetector(
                              onTap: () => AppTranslations.changeLanguage(code),
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 5,
                                ),
                                decoration: BoxDecoration(
                                  color: active
                                      ? AppColors.primary
                                      : Colors.transparent,
                                  borderRadius: BorderRadius.circular(9),
                                ),
                                child: Text(
                                  code.toUpperCase(),
                                  style: TextStyle(
                                    color: active
                                        ? Colors.white
                                        : AppColors.textSecondary,
                                    fontSize: 11,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ),
                            );
                          }).toList(),
                        ),
                      ),
                    ],
                  ),
                ),

                // Main Scrollable Body
                Expanded(
                  child: _loading
                      ? const Center(
                          child: CircularProgressIndicator(
                            color: AppColors.primary,
                          ),
                        )
                      : ListView(
                          controller: _scrollController,
                          physics: const BouncingScrollPhysics(),
                          padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
                          children: [
                            // Question from FinTax – answer with text and/or photo / file
                            if (_fintaxQuery != null)
                              _CompanyQueryCard(
                                key: ValueKey('cdq_${_fintaxQuery!['asked_at']}'),
                                query: _fintaxQuery!,
                                isDe: isDe,
                                clientId: widget.user.id,
                                onAnswered: _loadMasterData,
                              ),
                            // Action needed banner (expandable dropdown to jump to missing items)
                            if (actionCount > 0) ...[
                              ActionNeededCardWidget(
                                count: actionCount,
                                isDe: isDe,
                                onTap: () => setState(
                                  () => _actionDropdownOpen = !_actionDropdownOpen,
                                ),
                              ),
                              if (_actionDropdownOpen)
                                Container(
                                  margin: const EdgeInsets.only(top: 8),
                                  padding: const EdgeInsets.all(12),
                                  decoration: BoxDecoration(
                                    color: AppColors.surface,
                                    borderRadius: BorderRadius.circular(16),
                                    border: Border.all(color: const Color(0xFFFCA5A5)),
                                  ),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.stretch,
                                    children: [
                                      if (needsPrevAdviser)
                                        _missingShortcutRow(
                                          title: AppTranslations.translate('yourPreviousAdviser'),
                                          onTap: () {
                                            setState(() => _actionDropdownOpen = false);
                                            _scrollToKey('previous_adviser');
                                          },
                                        ),
                                      for (final mKey in missingKeys)
                                        _missingShortcutRow(
                                          title: _itemTitle(mKey, false),
                                          onTap: () {
                                            setState(() => _actionDropdownOpen = false);
                                            _scrollToKey(mKey, expandForm: true);
                                          },
                                        ),
                                    ],
                                  ),
                                ),
                              const SizedBox(height: 16),
                            ],

                            // Top Company Profile Card with CIRCULAR PROGRESS BAR
                            Container(
                              padding: const EdgeInsets.all(20),
                              decoration: BoxDecoration(
                                gradient: const LinearGradient(
                                  colors: [Color(0xFF0A2E2E), Color(0xFF0F172A)],
                                  begin: Alignment.topLeft,
                                  end: Alignment.bottomRight,
                                ),
                                borderRadius: BorderRadius.circular(24),
                                border: Border.all(
                                  color: cardBorderColor.withValues(alpha: 0.75),
                                  width: 1.5,
                                ),
                                boxShadow: [
                                  BoxShadow(
                                    color: cardBorderColor.withValues(alpha: 0.14),
                                    blurRadius: 18,
                                    offset: const Offset(0, 8),
                                  ),
                                ],
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    crossAxisAlignment: CrossAxisAlignment.center,
                                    children: [
                                      // Left info
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Wrap(
                                              spacing: 6,
                                              runSpacing: 6,
                                              crossAxisAlignment:
                                                  WrapCrossAlignment.center,
                                              children: [
                                                Text(
                                                  AppTranslations.translate(
                                                    'yourCompanyProfile',
                                                  ),
                                                  style: TextStyle(
                                                    color: Colors.white
                                                        .withValues(alpha: 0.72),
                                                    fontSize: 12.5,
                                                    fontWeight: FontWeight.w700,
                                                  ),
                                                ),
                                                // Status pill: Green Verified OR Yellow Incomplete
                                                Container(
                                                  padding:
                                                      const EdgeInsets.symmetric(
                                                    horizontal: 8,
                                                    vertical: 3,
                                                  ),
                                                  decoration: BoxDecoration(
                                                    color: ringColor.withValues(
                                                      alpha: 0.18,
                                                    ),
                                                    borderRadius:
                                                        BorderRadius.circular(8),
                                                    border: Border.all(
                                                      color: ringColor.withValues(
                                                        alpha: 0.65,
                                                      ),
                                                    ),
                                                  ),
                                                  child: Row(
                                                    mainAxisSize:
                                                        MainAxisSize.min,
                                                    children: [
                                                      Icon(
                                                        isComplete
                                                            ? Icons
                                                                .verified_rounded
                                                            : Icons
                                                                .schedule_rounded,
                                                        color: ringColor,
                                                        size: 13,
                                                      ),
                                                      const SizedBox(width: 4),
                                                      Text(
                                                        isComplete
                                                            ? AppTranslations
                                                                .translate(
                                                                'verified',
                                                              )
                                                            : AppTranslations
                                                                .translate(
                                                                'incomplete',
                                                              ),
                                                        style: TextStyle(
                                                          color: ringColor,
                                                          fontSize: 11,
                                                          fontWeight:
                                                              FontWeight.w800,
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                                if (isDraft)
                                                  Container(
                                                    padding: const EdgeInsets
                                                        .symmetric(
                                                      horizontal: 7,
                                                      vertical: 3,
                                                    ),
                                                    decoration: BoxDecoration(
                                                      color: const Color(
                                                        0xFFEF4444,
                                                      ).withValues(alpha: 0.2),
                                                      borderRadius:
                                                          BorderRadius.circular(
                                                        8,
                                                      ),
                                                      border: Border.all(
                                                        color: const Color(
                                                          0xFFEF4444,
                                                        ).withValues(alpha: 0.7),
                                                      ),
                                                    ),
                                                    child: Text(
                                                      AppTranslations.translate(
                                                        'draft',
                                                      ),
                                                      style: const TextStyle(
                                                        color: Color(0xFFFCA5A5),
                                                        fontSize: 10.5,
                                                        fontWeight:
                                                            FontWeight.w800,
                                                      ),
                                                    ),
                                                  ),
                                              ],
                                            ),
                                            const SizedBox(height: 8),
                                            Text(
                                              displayCompanyName,
                                              style: const TextStyle(
                                                color: Colors.white,
                                                fontSize: 20,
                                                fontWeight: FontWeight.w900,
                                              ),
                                            ),
                                            const SizedBox(height: 3),
                                            Text(
                                              '$legalFormDisplay • ${AppTranslations.translate(current.situation)}',
                                              style: TextStyle(
                                                color: Colors.white
                                                    .withValues(alpha: 0.75),
                                                fontSize: 12.5,
                                                fontWeight: FontWeight.w600,
                                              ),
                                            ),
                                            const SizedBox(height: 10),
                                            Text(
                                              isDe
                                                  ? '$completedRequired von $totalRequired erledigt • ${current.documentsCount} Dokumente'
                                                  : '$completedRequired of $totalRequired done • ${current.documentsCount} Documents',
                                              style: TextStyle(
                                                color: ringColor,
                                                fontSize: 12.5,
                                                fontWeight: FontWeight.w800,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                      const SizedBox(width: 14),
                                      // Circular Progress Indicator
                                      SizedBox(
                                        width: 86,
                                        height: 86,
                                        child: TweenAnimationBuilder<double>(
                                          tween: Tween<double>(
                                            begin: 0,
                                            end: progressFraction,
                                          ),
                                          duration: const Duration(
                                            milliseconds: 500,
                                          ),
                                          curve: Curves.easeOutCubic,
                                          builder: (context, animVal, _) {
                                            return Stack(
                                              alignment: Alignment.center,
                                              children: [
                                                SizedBox(
                                                  width: 82,
                                                  height: 82,
                                                  child:
                                                      CircularProgressIndicator(
                                                    value: animVal,
                                                    strokeWidth: 7.5,
                                                    strokeCap: StrokeCap.round,
                                                    backgroundColor: ringColor
                                                        .withValues(alpha: 0.2),
                                                    valueColor:
                                                        AlwaysStoppedAnimation<
                                                            Color>(ringColor),
                                                  ),
                                                ),
                                                Column(
                                                  mainAxisSize: MainAxisSize.min,
                                                  children: [
                                                    if (isComplete) ...[
                                                      Icon(
                                                        Icons.verified_rounded,
                                                        color: ringColor,
                                                        size: 20,
                                                      ),
                                                      const SizedBox(height: 1),
                                                      Text(
                                                        '100%',
                                                        style: TextStyle(
                                                          color: ringColor,
                                                          fontSize: 12,
                                                          fontWeight:
                                                              FontWeight.w900,
                                                        ),
                                                      ),
                                                      Text(
                                                        AppTranslations
                                                            .translate(
                                                          'verified',
                                                        ),
                                                        style: TextStyle(
                                                          color: ringColor,
                                                          fontSize: 9.5,
                                                          fontWeight:
                                                              FontWeight.w800,
                                                        ),
                                                      ),
                                                    ] else ...[
                                                      Text(
                                                        '$progressPercent%',
                                                        style: TextStyle(
                                                          color: ringColor,
                                                          fontSize: 19,
                                                          fontWeight:
                                                              FontWeight.w900,
                                                        ),
                                                      ),
                                                      Text(
                                                        '$completedRequired/$totalRequired',
                                                        style: TextStyle(
                                                          color: Colors.white
                                                              .withValues(
                                                            alpha: 0.7,
                                                          ),
                                                          fontSize: 10.5,
                                                          fontWeight:
                                                              FontWeight.w700,
                                                        ),
                                                      ),
                                                    ],
                                                  ],
                                                ),
                                              ],
                                            );
                                          },
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 16),
                                  GestureDetector(
                                    onTap: () {
                                      Navigator.push(
                                        context,
                                        MaterialPageRoute(
                                          builder: (_) =>
                                              CompanyDetailsViewScreen(
                                            user: widget.user,
                                            initialData: _buildCurrentMasterData(),
                                          ),
                                        ),
                                      );
                                    },
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(
                                        vertical: 13,
                                        horizontal: 16,
                                      ),
                                      decoration: BoxDecoration(
                                        color: Colors.white
                                            .withValues(alpha: 0.12),
                                        borderRadius: BorderRadius.circular(14),
                                        border: Border.all(
                                          color: Colors.white
                                              .withValues(alpha: 0.18),
                                        ),
                                      ),
                                      child: Row(
                                        mainAxisAlignment:
                                            MainAxisAlignment.center,
                                        children: [
                                          const Icon(
                                            Icons.play_arrow_rounded,
                                            color: Colors.white,
                                            size: 20,
                                          ),
                                          const SizedBox(width: 8),
                                          Text(
                                            AppTranslations.translate(
                                              'viewAllData',
                                            ),
                                            style: const TextStyle(
                                              color: Colors.white,
                                              fontSize: 14.5,
                                              fontWeight: FontWeight.w800,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),

                            const SizedBox(height: 18),
                            Text(
                              AppTranslations.translate('mrSetupIntro'),
                              style: const TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 13,
                                height: 1.35,
                              ),
                            ),
                            const SizedBox(height: 22),

                            // Q1: Legal Form
                            const Text(
                              '1',
                              style: TextStyle(
                                color: AppColors.primary,
                                fontSize: 13,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              AppTranslations.translate('legalFormQuestion'),
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 17,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                  child: _legalFormCard(
                                    title: AppTranslations.translate(
                                      'soleProprietorship',
                                    ),
                                    subtitle: AppTranslations.translate(
                                      'inclFreelancers',
                                    ),
                                    selected: current.legalForm ==
                                        'Sole proprietorship',
                                    onTap: () => setState(() {
                                      _masterData = _masterData.copyWith(
                                        legalForm: 'Sole proprietorship',
                                      );
                                    }),
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: _legalFormCard(
                                    title: 'GmbH / UG',
                                    subtitle: AppTranslations.translate(
                                      'limitedCompany',
                                    ),
                                    selected:
                                        current.legalForm == 'GmbH / UG',
                                    onTap: () => setState(() {
                                      _masterData = _masterData.copyWith(
                                        legalForm: 'GmbH / UG',
                                      );
                                    }),
                                  ),
                                ),
                              ],
                            ),

                            const SizedBox(height: 24),
                            // Q2: Situation
                            const Text(
                              '2',
                              style: TextStyle(
                                color: AppColors.primary,
                                fontSize: 13,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              AppTranslations.translate('situationQuestion'),
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 17,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 12),
                            for (final sit in const [
                              {'key': 'newBusiness', 'subKey': 'mrNewBusinessSub'},
                              {
                                'key': 'existingNoAdvisor',
                                'subKey': 'mrExistingNoAdvisorSub',
                              },
                              {
                                'key': 'existingSwitching',
                                'subKey': 'mrExistingSwitchingSub',
                              },
                            ]) ...[
                              GestureDetector(
                                onTap: () => setState(() {
                                  _masterData = _masterData.copyWith(
                                    situation: sit['key']!,
                                  );
                                }),
                                child: Container(
                                  margin: const EdgeInsets.only(bottom: 10),
                                  padding: const EdgeInsets.all(16),
                                  decoration: BoxDecoration(
                                    color: current.situation == sit['key']
                                        ? const Color(0xFF0F2C24)
                                        : AppColors.surface,
                                    borderRadius: BorderRadius.circular(16),
                                    border: Border.all(
                                      color: current.situation == sit['key']
                                          ? const Color(0xFF10B981)
                                          : AppColors.border,
                                      width: current.situation == sit['key']
                                          ? 1.5
                                          : 1,
                                    ),
                                  ),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        AppTranslations.translate(sit['key']!),
                                        style: TextStyle(
                                          color: current.situation == sit['key']
                                              ? const Color(0xFF6EE7B7)
                                              : AppColors.textPrimary,
                                          fontSize: 14.5,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                      const SizedBox(height: 3),
                                      Text(
                                        AppTranslations.translate(
                                          sit['subKey']!,
                                        ),
                                        style: TextStyle(
                                          color: current.situation == sit['key']
                                              ? Colors.white70
                                              : AppColors.textSecondary,
                                          fontSize: 12.5,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ],

                            const SizedBox(height: 20),
                            // Q3: Hire / Have employees
                            const Text(
                              '3',
                              style: TextStyle(
                                color: AppColors.primary,
                                fontSize: 13,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              AppTranslations.translate(
                                'hireEmployeesQuestion',
                              ),
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 17,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                ChoiceChip(
                                  label: Text(AppTranslations.translate('yes')),
                                  selected: current.hasEmployees,
                                  selectedColor: const Color(0xFF10B981)
                                      .withValues(alpha: 0.2),
                                  onSelected: (_) => setState(() {
                                    _masterData = _masterData.copyWith(
                                      hasEmployees: true,
                                    );
                                  }),
                                ),
                                const SizedBox(width: 10),
                                ChoiceChip(
                                  label: Text(AppTranslations.translate('no')),
                                  selected: !current.hasEmployees,
                                  selectedColor: const Color(0xFF10B981)
                                      .withValues(alpha: 0.2),
                                  onSelected: (_) => setState(() {
                                    _masterData = _masterData.copyWith(
                                      hasEmployees: false,
                                    );
                                  }),
                                ),
                              ],
                            ),

                            // Section 4: Previous Adviser (when switching adviser)
                            if (current.situation == 'existingSwitching') ...[
                              const SizedBox(height: 24),
                              Container(
                                key: _itemKeys['previous_adviser'],
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text(
                                      '4',
                                      style: TextStyle(
                                        color: AppColors.primary,
                                        fontSize: 13,
                                        fontWeight: FontWeight.w900,
                                      ),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      AppTranslations.translate(
                                        'yourPreviousAdviser',
                                      ),
                                      style: const TextStyle(
                                        color: AppColors.textPrimary,
                                        fontSize: 17,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    const SizedBox(height: 14),
                                    _buildTextField(
                                      AppTranslations.translate('firmName'),
                                      _firmNameCtrl,
                                    ),
                                    const SizedBox(height: 12),
                                    _buildTextField(
                                      '${AppTranslations.translate('address')} *',
                                      _prevAddressCtrl,
                                    ),
                                    const SizedBox(height: 12),
                                    _buildTextField(
                                      AppTranslations.translate('phone'),
                                      _phoneCtrl,
                                    ),
                                    const SizedBox(height: 12),
                                    _buildTextField(
                                      '${AppTranslations.translate('email')} *',
                                      _emailCtrl,
                                    ),
                                    const SizedBox(height: 12),
                                    _buildTextField(
                                      AppTranslations.translate('contactPerson'),
                                      _contactPersonCtrl,
                                    ),
                                    const SizedBox(height: 14),
                                    if (current.previousAdviser.documentFilename !=
                                        null)
                                      Padding(
                                        padding:
                                            const EdgeInsets.only(bottom: 10),
                                        child: Container(
                                          padding: const EdgeInsets.all(10),
                                          decoration: BoxDecoration(
                                            color: AppColors.emeraldBox,
                                            borderRadius:
                                                BorderRadius.circular(10),
                                          ),
                                          child: Row(
                                            children: [
                                              const Icon(
                                                Icons.check_circle_rounded,
                                                color: AppColors.emeraldIcon,
                                                size: 16,
                                              ),
                                              const SizedBox(width: 8),
                                              Expanded(
                                                child: Text(
                                                  current.previousAdviser
                                                      .documentFilename!,
                                                  style: const TextStyle(
                                                    color:
                                                        AppColors.emeraldIcon,
                                                    fontSize: 12.5,
                                                    fontWeight: FontWeight.w700,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    OutlinedButton(
                                      onPressed: _uploadingItemKey ==
                                              'previous_adviser'
                                          ? null
                                          : () => _showUploadSourceSheet(
                                                'previous_adviser',
                                                AppTranslations.translate(
                                                  'yourPreviousAdviser',
                                                ),
                                              ),
                                      style: OutlinedButton.styleFrom(
                                        foregroundColor: AppColors.primary,
                                        side: const BorderSide(
                                          color: AppColors.border,
                                        ),
                                        shape: RoundedRectangleBorder(
                                          borderRadius:
                                              BorderRadius.circular(12),
                                        ),
                                        padding: const EdgeInsets.symmetric(
                                          vertical: 12,
                                        ),
                                      ),
                                      child: _uploadingItemKey ==
                                              'previous_adviser'
                                          ? const SizedBox(
                                              width: 18,
                                              height: 18,
                                              child: CircularProgressIndicator(
                                                strokeWidth: 2,
                                                color: AppColors.primary,
                                              ),
                                            )
                                          : Row(
                                              mainAxisAlignment:
                                                  MainAxisAlignment.center,
                                              children: [
                                                const Icon(
                                                  Icons.camera_alt_outlined,
                                                  size: 16,
                                                ),
                                                const SizedBox(width: 6),
                                                Text(
                                                  AppTranslations.translate(
                                                    'actionUpload',
                                                  ),
                                                  style: const TextStyle(
                                                    fontWeight: FontWeight.w700,
                                                  ),
                                                ),
                                              ],
                                            ),
                                    ),
                                    const SizedBox(height: 10),
                                    CheckboxListTile(
                                      title: Text(
                                        AppTranslations.translate(
                                          'authorizeAdviserNotice',
                                        ),
                                        style: const TextStyle(
                                          color: AppColors.textPrimary,
                                          fontSize: 13,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                      value: current
                                          .previousAdviser.authorizeAdviser,
                                      onChanged: (v) => setState(() {
                                        _masterData = _masterData.copyWith(
                                          previousAdviser: _masterData
                                              .previousAdviser
                                              .copyWith(
                                            authorizeAdviser: v ?? true,
                                          ),
                                        );
                                      }),
                                      controlAffinity:
                                          ListTileControlAffinity.leading,
                                      contentPadding: EdgeInsets.zero,
                                      activeColor: const Color(0xFF10B981),
                                    ),
                                  ],
                                ),
                              ),
                            ],

                            const SizedBox(height: 24),
                            // Section 5 (or 4): Dynamic Checklist
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        current.situation == 'existingSwitching'
                                            ? '5'
                                            : '4',
                                        style: const TextStyle(
                                          color: AppColors.primary,
                                          fontSize: 13,
                                          fontWeight: FontWeight.w900,
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        AppTranslations.translate(
                                          'whatWeNeedFromYou',
                                        ),
                                        style: const TextStyle(
                                          color: AppColors.textPrimary,
                                          fontSize: 17,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 10,
                                    vertical: 5,
                                  ),
                                  decoration: BoxDecoration(
                                    color: isComplete
                                        ? AppColors.greenBox
                                        : AppColors.accentGoldLight,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Text(
                                    isDe
                                        ? '$completedRequired von $totalRequired erledigt'
                                        : '$completedRequired of $totalRequired done',
                                    style: TextStyle(
                                      color: isComplete
                                          ? AppColors.greenIcon
                                          : AppColors.accentGoldDark,
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 14),

                            for (final def in visibleItems) ...[
                              _buildChecklistItemCard(def, current, isDe),
                              const SizedBox(height: 12),
                            ],

                            const SizedBox(height: 10),
                            // We take care of this
                            Container(
                              padding: const EdgeInsets.all(18),
                              decoration: BoxDecoration(
                                color: const Color(0xFF0F172A),
                                borderRadius: BorderRadius.circular(20),
                                border: Border.all(color: AppColors.border),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    AppTranslations.translate(
                                      'weTakeCareOfThis',
                                    ),
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 16,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                  const SizedBox(height: 10),
                                  for (final bulletKey in const [
                                    'mrCareBullet1',
                                    'mrCareBullet2',
                                    'mrCareBullet3',
                                    'mrCareBullet4',
                                    'mrCareBullet5',
                                    'mrCareBullet6',
                                  ])
                                    Padding(
                                      padding: const EdgeInsets.only(bottom: 6),
                                      child: Row(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          const Text(
                                            '• ',
                                            style: TextStyle(
                                              color: Color(0xFF10B981),
                                              fontWeight: FontWeight.w900,
                                            ),
                                          ),
                                          Expanded(
                                            child: Text(
                                              AppTranslations.translate(
                                                bulletKey,
                                              ),
                                              style: const TextStyle(
                                                color: Colors.white70,
                                                fontSize: 12.5,
                                                height: 1.35,
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                ],
                              ),
                            ),
                          ],
                        ),
                ),

                // Bottom Sticky CTA Bar
                Container(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  decoration: const BoxDecoration(
                    color: AppColors.background,
                    border: Border(top: BorderSide(color: AppColors.borderLight)),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: (_savingDraft || _submitting)
                              ? null
                              : () => _saveDraft(),
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            side: const BorderSide(color: AppColors.border),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                            ),
                          ),
                          child: _savingDraft
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: AppColors.primary,
                                  ),
                                )
                              : Text(
                                  AppTranslations.translate('saveDraft'),
                                  style: const TextStyle(
                                    color: AppColors.textPrimary,
                                    fontWeight: FontWeight.w700,
                                    fontSize: 14.5,
                                  ),
                                ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        flex: 2,
                        child: ElevatedButton(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: isComplete
                                ? const Color(0xFF10B981)
                                : AppColors.primary,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            elevation: 0,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                            ),
                          ),
                          onPressed: (_savingDraft || _submitting)
                              ? null
                              : _submitToFinTax,
                          child: _submitting
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: Colors.white,
                                  ),
                                )
                              : Text(
                                  AppTranslations.translate('sendToFinTax'),
                                  style: const TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  // ---------------------------------------------------------------------------
  // SUB-WIDGET BUILDERS
  // ---------------------------------------------------------------------------
  Widget _missingShortcutRow({
    required String title,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 6),
        child: Row(
          children: [
            const Icon(
              Icons.radio_button_unchecked_rounded,
              color: Color(0xFFB91C1C),
              size: 16,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                title,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 13.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            const Icon(
              Icons.arrow_forward_rounded,
              color: AppColors.textSecondary,
              size: 16,
            ),
          ],
        ),
      ),
    );
  }

  Widget _legalFormCard({
    required String title,
    required String subtitle,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: selected ? const Color(0xFF10B981) : AppColors.border,
            width: selected ? 1.5 : 1,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: TextStyle(
                color: selected
                    ? const Color(0xFF10B981)
                    : AppColors.textPrimary,
                fontSize: 14,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              subtitle,
              style: const TextStyle(
                color: AppColors.textSecondary,
                fontSize: 12,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildChecklistItemCard(
    MasterChecklistItemDef def,
    CompanyMasterData current,
    bool isDe,
  ) {
    final rec = current.items[def.key];
    final title = _itemTitle(def.key, def.isRequired);
    final subtitle = _itemSubtitle(def.key);

    if (def.isSignature) {
      return _checklistCardSign(
        key: _itemKeys[def.key],
        itemKey: def.key,
        title: title,
        subtitle: subtitle,
        checked: current.isItemCompleted(def.key),
        signatureData: current.signatureData,
        isDe: isDe,
      );
    }

    if (def.isUploadOnly) {
      return _checklistCardUpload(
        key: _itemKeys[def.key],
        itemKey: def.key,
        title: title,
        subtitle: subtitle,
        checked: current.isItemCompleted(def.key),
        filename: rec?.filename,
        isDe: isDe,
      );
    }

    return _checklistCardWithForm(
      key: _itemKeys[def.key],
      itemKey: def.key,
      title: title,
      subtitle: subtitle,
      badge: def.isRequired ? null : AppTranslations.translate('optional'),
      checked: current.isItemCompleted(def.key),
      source: rec?.source,
      filename: rec?.filename,
      enteredText: _enteredSummaryFor(def.key, rec, isDe),
      formChildren: _formFieldsFor(def.key),
    );
  }

  List<Widget> _formFieldsFor(String key) {
    switch (key) {
      case 'company_info':
        return [
          _buildTextField(AppTranslations.translate('companyName'), _companyNameCtrl),
          const SizedBox(height: 12),
          _buildTextField(AppTranslations.translate('address'), _addressCtrl),
          const SizedBox(height: 12),
          Text(
            AppTranslations.translate('industry'),
            style: const TextStyle(
              color: AppColors.textPrimary,
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 6),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
            decoration: BoxDecoration(
              color: AppColors.background,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: AppColors.border),
            ),
            child: DropdownButtonHideUnderline(
              child: DropdownButton<String>(
                value: _industry,
                isExpanded: true,
                dropdownColor: AppColors.surface,
                style: const TextStyle(
                  color: AppColors.textPrimary,
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                ),
                items: _industryOptions
                    .map(
                      (opt) => DropdownMenuItem(value: opt, child: Text(opt)),
                    )
                    .toList(),
                onChanged: (v) =>
                    setState(() => _industry = v ?? 'Restaurant / hotel'),
              ),
            ),
          ),
        ];
      case 'bank_account':
        return [
          _buildTextField(AppTranslations.translate('iban'), _ibanCtrl),
          const SizedBox(height: 12),
          _buildTextField(
            AppTranslations.translate('accountHolder'),
            _accountHolderCtrl,
          ),
        ];
      case 'shareholder_tax_ids':
        return [
          _buildTextField(AppTranslations.translate('taxIdLabel'), _taxIdCtrl),
        ];
      case 'tax_number':
        return [
          _buildTextField(
            AppTranslations.translate('taxNumberLabel'),
            _taxNoCtrl,
          ),
          const SizedBox(height: 12),
          _buildTextField(
            AppTranslations.translate('taxOfficeLabel'),
            _taxOfficeCtrl,
          ),
        ];
      case 'employer_number':
        return [
          _buildTextField(
            AppTranslations.translate('employerNumberLabel'),
            _employerNoCtrl,
          ),
        ];
      case 'bg_insurance':
        return [
          _buildTextField(AppTranslations.translate('bgNameLabel'), _bgNameCtrl),
          const SizedBox(height: 12),
          _buildTextField(
            AppTranslations.translate('companyNo15Digits'),
            _bgNoCtrl,
          ),
          const SizedBox(height: 12),
          _buildTextField(AppTranslations.translate('pin'), _bgPinCtrl),
        ];
      default:
        return [];
    }
  }

  Widget _buildTextField(String label, TextEditingController ctrl) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            color: AppColors.textPrimary,
            fontSize: 13,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 6),
        TextField(
          controller: ctrl,
          onChanged: (_) => setState(() {}),
          style: const TextStyle(
            color: AppColors.textPrimary,
            fontSize: 14,
            fontWeight: FontWeight.w600,
          ),
          decoration: InputDecoration(
            filled: true,
            fillColor: AppColors.background,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: AppColors.border),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: AppColors.border),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: const BorderSide(color: AppColors.primary),
            ),
          ),
        ),
      ],
    );
  }

  Widget _checklistCardWithForm({
    Key? key,
    required String itemKey,
    required String title,
    required String subtitle,
    String? badge,
    required bool checked,
    String? source,
    String? filename,
    String? enteredText,
    required List<Widget> formChildren,
  }) {
    final isExpanded = _expandedForms[itemKey] ?? false;
    final isUploading = _uploadingItemKey == itemKey;

    return Container(
      key: key,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: checked ? const Color(0xFF10B981) : AppColors.border,
          width: checked ? 1.5 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 24,
                height: 24,
                decoration: BoxDecoration(
                  color: checked ? const Color(0xFF10B981) : Colors.transparent,
                  borderRadius: BorderRadius.circular(7),
                  border: Border.all(
                    color: checked
                        ? const Color(0xFF10B981)
                        : AppColors.borderStrong,
                    width: 2,
                  ),
                ),
                child: checked
                    ? const Icon(
                        Icons.check_rounded,
                        color: Colors.white,
                        size: 16,
                      )
                    : null,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            title,
                            style: const TextStyle(
                              color: AppColors.textPrimary,
                              fontSize: 14.5,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        if (checked && source != null)
                          Container(
                            margin: const EdgeInsets.only(left: 6),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.emeraldBox,
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              _sourceLabel(source),
                              style: const TextStyle(
                                color: AppColors.emeraldIcon,
                                fontSize: 10,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          )
                        else if (badge != null)
                          Container(
                            margin: const EdgeInsets.only(left: 6),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.background,
                              borderRadius: BorderRadius.circular(6),
                              border: Border.all(color: AppColors.border),
                            ),
                            child: Text(
                              badge,
                              style: const TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 10,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      subtitle,
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 12.5,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (enteredText != null && checked && !isExpanded) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.background,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '✓ $enteredText',
                    style: const TextStyle(
                      color: Color(0xFF059669),
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if (filename != null &&
                      filename.isNotEmpty &&
                      !enteredText.contains(filename)) ...[
                    const SizedBox(height: 4),
                    Text(
                      '📎 $filename',
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
          const SizedBox(height: 14),
          if (isExpanded) ...[
            ...formChildren,
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _toggleForm(itemKey),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textPrimary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(
                      AppTranslations.translate('cancel'),
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: ElevatedButton(
                    onPressed: () => _handleApply(itemKey),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF10B981),
                      foregroundColor: Colors.white,
                      elevation: 0,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(
                      AppTranslations.translate('apply'),
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
              ],
            ),
          ] else if (checked) ...[
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _handleRemove(itemKey),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textPrimary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(
                      AppTranslations.translate('remove'),
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _toggleForm(itemKey),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textPrimary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.edit_outlined, size: 16),
                        const SizedBox(width: 6),
                        Text(
                          AppTranslations.translate('edit'),
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ] else ...[
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: isUploading
                        ? null
                        : () => _showUploadSourceSheet(itemKey, title),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.primary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: isUploading
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: AppColors.primary,
                            ),
                          )
                        : Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Icon(Icons.camera_alt_outlined, size: 16),
                              const SizedBox(width: 6),
                              Text(
                                AppTranslations.translate('actionUpload'),
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _toggleForm(itemKey),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.primary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.keyboard_outlined, size: 16),
                        const SizedBox(width: 6),
                        Text(
                          AppTranslations.translate('typeIn'),
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _checklistCardUpload({
    Key? key,
    required String itemKey,
    required String title,
    required String subtitle,
    required bool checked,
    String? filename,
    required bool isDe,
  }) {
    final isUploading = _uploadingItemKey == itemKey;

    return Container(
      key: key,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: checked ? const Color(0xFF10B981) : AppColors.border,
          width: checked ? 1.5 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 24,
                height: 24,
                decoration: BoxDecoration(
                  color: checked ? const Color(0xFF10B981) : Colors.transparent,
                  borderRadius: BorderRadius.circular(7),
                  border: Border.all(
                    color: checked
                        ? const Color(0xFF10B981)
                        : AppColors.borderStrong,
                    width: 2,
                  ),
                ),
                child: checked
                    ? const Icon(
                        Icons.check_rounded,
                        color: Colors.white,
                        size: 16,
                      )
                    : null,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 14.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      subtitle,
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 12.5,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (checked && filename != null && filename.isNotEmpty) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.background,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(
                '✓ $filename',
                style: const TextStyle(
                  color: Color(0xFF059669),
                  fontSize: 12.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ],
          const SizedBox(height: 14),
          if (checked)
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _handleRemove(itemKey),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.error,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(
                      AppTranslations.translate('remove'),
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton(
                    onPressed: isUploading
                        ? null
                        : () => _showUploadSourceSheet(itemKey, title),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textPrimary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: isUploading
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: AppColors.primary,
                            ),
                          )
                        : Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Icon(Icons.refresh_rounded, size: 16),
                              const SizedBox(width: 6),
                              Text(
                                isDe ? 'Ersetzen' : 'Replace',
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                  ),
                ),
              ],
            )
          else
            SizedBox(
              width: double.infinity,
              child: OutlinedButton(
                onPressed: isUploading
                    ? null
                    : () => _showUploadSourceSheet(itemKey, title),
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.primary,
                  side: const BorderSide(color: AppColors.border),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                  padding: const EdgeInsets.symmetric(vertical: 12),
                ),
                child: isUploading
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: AppColors.primary,
                        ),
                      )
                    : Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Icon(Icons.camera_alt_outlined, size: 16),
                          const SizedBox(width: 6),
                          Text(
                            AppTranslations.translate('actionUpload'),
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                        ],
                      ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _checklistCardSign({
    Key? key,
    required String itemKey,
    required String title,
    required String subtitle,
    required bool checked,
    String? signatureData,
    required bool isDe,
  }) {
    Uint8List? sigBytes;
    if (signatureData != null && signatureData.isNotEmpty) {
      try {
        final rawB64 = signatureData.contains(',')
            ? signatureData.split(',').last
            : signatureData;
        sigBytes = base64Decode(rawB64);
      } catch (_) {
        sigBytes = null;
      }
    }

    return Container(
      key: key,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: checked ? const Color(0xFF10B981) : AppColors.border,
          width: checked ? 1.5 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 24,
                height: 24,
                decoration: BoxDecoration(
                  color: checked ? const Color(0xFF10B981) : Colors.transparent,
                  borderRadius: BorderRadius.circular(7),
                  border: Border.all(
                    color: checked
                        ? const Color(0xFF10B981)
                        : AppColors.borderStrong,
                    width: 2,
                  ),
                ),
                child: checked
                    ? const Icon(
                        Icons.check_rounded,
                        color: Colors.white,
                        size: 16,
                      )
                    : null,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(
                        color: AppColors.textPrimary,
                        fontSize: 14.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      subtitle,
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 12.5,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (checked) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.background,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isDe ? '✓ Digital unterschrieben' : '✓ Signed digitally',
                    style: const TextStyle(
                      color: Color(0xFF059669),
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if (sigBytes != null) ...[
                    const SizedBox(height: 8),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(8),
                      child: Image.memory(
                        sigBytes,
                        height: 60,
                        fit: BoxFit.contain,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
          const SizedBox(height: 14),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton(
              onPressed: () =>
                  checked ? _handleRemove(itemKey) : _openSignaturePadDialog(),
              style: OutlinedButton.styleFrom(
                foregroundColor: checked ? AppColors.error : AppColors.primary,
                side: const BorderSide(color: AppColors.border),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
                padding: const EdgeInsets.symmetric(vertical: 12),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(
                    checked ? Icons.delete_outline_rounded : Icons.edit_outlined,
                    size: 16,
                  ),
                  const SizedBox(width: 6),
                  Text(
                    checked
                        ? AppTranslations.translate('remove')
                        : AppTranslations.translate('signNow'),
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

// =============================================================================
// INTERACTIVE DIGITAL SIGNATURE DIALOG (Exports PNG Data URL)
// =============================================================================
class _SignaturePadDialog extends StatefulWidget {
  final String signerName;
  const _SignaturePadDialog({required this.signerName});

  @override
  State<_SignaturePadDialog> createState() => _SignaturePadDialogState();
}

class _SignaturePadDialogState extends State<_SignaturePadDialog> {
  final List<List<Offset>> _strokes = [];
  List<Offset> _currentStroke = [];
  Size _canvasSize = const Size(320, 180);

  bool get _hasInk => _strokes.any((s) => s.isNotEmpty);

  Future<void> _exportAndReturn() async {
    if (!_hasInk) {
      AppSnackbar.warning(
        context,
        AppTranslations.translate('mrSignEmptyErr'),
      );
      return;
    }

    final width = _canvasSize.width > 0 ? _canvasSize.width : 320.0;
    final height = _canvasSize.height > 0 ? _canvasSize.height : 180.0;

    final recorder = ui.PictureRecorder();
    final canvas = Canvas(
      recorder,
      Rect.fromLTWH(0, 0, width, height),
    );

    canvas.drawRect(
      Rect.fromLTWH(0, 0, width, height),
      Paint()..color = Colors.white,
    );

    final paint = Paint()
      ..color = const Color(0xFF0F172A)
      ..strokeWidth = 3.0
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke;

    for (final stroke in _strokes) {
      if (stroke.length == 1) {
        canvas.drawCircle(stroke.first, 1.5, paint..style = PaintingStyle.fill);
        paint.style = PaintingStyle.stroke;
      } else if (stroke.length > 1) {
        final path = Path()..moveTo(stroke.first.dx, stroke.first.dy);
        for (var i = 1; i < stroke.length; i++) {
          path.lineTo(stroke[i].dx, stroke[i].dy);
        }
        canvas.drawPath(path, paint);
      }
    }

    final picture = recorder.endRecording();
    final img = await picture.toImage(width.round(), height.round());
    final byteData = await img.toByteData(format: ui.ImageByteFormat.png);
    if (byteData == null || !mounted) return;

    final base64Png = base64Encode(byteData.buffer.asUint8List());
    Navigator.pop(context, 'data:image/png;base64,$base64Png');
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: AppColors.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    AppTranslations.translate('mrDigitalSignature'),
                    style: const TextStyle(
                      color: AppColors.textPrimary,
                      fontSize: 18,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.close_rounded),
                  onPressed: () => Navigator.pop(context),
                ),
              ],
            ),
            Text(
              AppTranslations.translate('mrSignHint'),
              style: const TextStyle(
                color: AppColors.textSecondary,
                fontSize: 12.5,
              ),
            ),
            const SizedBox(height: 14),
            LayoutBuilder(
              builder: (context, constraints) {
                final w = constraints.maxWidth;
                const h = 190.0;
                _canvasSize = Size(w, h);
                return Container(
                  width: w,
                  height: h,
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: AppColors.borderStrong, width: 1.5),
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(15),
                    child: GestureDetector(
                      onPanStart: (details) {
                        setState(() {
                          _currentStroke = [details.localPosition];
                          _strokes.add(_currentStroke);
                        });
                      },
                      onPanUpdate: (details) {
                        setState(() {
                          _currentStroke.add(details.localPosition);
                        });
                      },
                      onPanEnd: (_) {
                        _currentStroke = [];
                      },
                      child: CustomPaint(
                        painter: _SignaturePainter(_strokes),
                        size: Size(w, h),
                      ),
                    ),
                  ),
                );
              },
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => setState(() => _strokes.clear()),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textPrimary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(
                      AppTranslations.translate('clear'),
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  flex: 2,
                  child: ElevatedButton(
                    onPressed: _exportAndReturn,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF10B981),
                      foregroundColor: Colors.white,
                      elevation: 0,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(
                      AppTranslations.translate('mrSignSubmit'),
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _SignaturePainter extends CustomPainter {
  final List<List<Offset>> strokes;
  _SignaturePainter(this.strokes);

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = const Color(0xFF0F172A)
      ..strokeWidth = 3.0
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke;

    for (final stroke in strokes) {
      if (stroke.length == 1) {
        canvas.drawCircle(stroke.first, 1.5, paint..style = PaintingStyle.fill);
        paint.style = PaintingStyle.stroke;
      } else if (stroke.length > 1) {
        final path = Path()..moveTo(stroke.first.dx, stroke.first.dy);
        for (var i = 1; i < stroke.length; i++) {
          path.lineTo(stroke[i].dx, stroke[i].dy);
        }
        canvas.drawPath(path, paint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _SignaturePainter oldDelegate) => true;
}

/// Alert card: question from FinTax about the company details, with answer field and optional photo / file.
class _CompanyQueryCard extends StatefulWidget {
  final Map<String, dynamic> query;
  final bool isDe;
  final String clientId;
  final Future<void> Function() onAnswered;

  const _CompanyQueryCard({
    super.key,
    required this.query,
    required this.isDe,
    required this.clientId,
    required this.onAnswered,
  });

  @override
  State<_CompanyQueryCard> createState() => _CompanyQueryCardState();
}

class _CompanyQueryCardState extends State<_CompanyQueryCard> {
  final TextEditingController _answer = TextEditingController();
  File? _file;
  bool _sending = false;

  @override
  void dispose() {
    _answer.dispose();
    super.dispose();
  }

  String _askedLabel() {
    try {
      final d = DateTime.parse((widget.query['asked_at'] ?? '').toString()).toLocal();
      final date =
          '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';
      return widget.isDe ? 'am $date' : 'on $date';
    } catch (_) {
      return '';
    }
  }

  Future<void> _pickFile() async {
    try {
      final res = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'png', 'jpg', 'jpeg'],
      );
      if (res != null && res.files.single.path != null) {
        setState(() => _file = File(res.files.single.path!));
      }
    } catch (e) {
      debugPrint('[CompanyQueryCard] pickFile error: $e');
    }
  }

  Future<void> _send() async {
    final isDe = widget.isDe;
    if (_answer.text.trim().isEmpty && _file == null) {
      AppSnackbar.error(context, isDe ? 'Bitte Antwort schreiben oder Datei anhängen' : 'Please write an answer or attach a file');
      return;
    }
    setState(() => _sending = true);
    final err = await ApiService.answerCompanyDetailsQuery(
      answer: _answer.text.trim(),
      file: _file,
      clientId: widget.clientId,
    );
    if (!mounted) return;
    setState(() => _sending = false);
    if (err == null) {
      AppSnackbar.success(context, isDe ? 'Antwort an FinTax gesendet' : 'Answer sent to FinTax');
      await widget.onAnswered();
    } else {
      AppSnackbar.error(context, err);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDe = widget.isDe;
    final msg = (widget.query['message'] ?? '').toString();
    final fileName = _file?.path.split(RegExp(r'[/\\]')).last;

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: const Color(0xFF3B1515),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: const Color(0xFFDC2626)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            isDe ? '💬 Rückfrage von FinTax' : '💬 Query from FinTax',
            style: const TextStyle(color: Color(0xFFF87171), fontSize: 15, fontWeight: FontWeight.w900),
          ),
          if (_askedLabel().isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(_askedLabel(), style: const TextStyle(color: Colors.white60, fontSize: 12)),
          ],
          const SizedBox(height: 10),
          Text(msg, style: const TextStyle(color: Colors.white, fontSize: 15, height: 1.35)),
          const SizedBox(height: 14),
          Text(isDe ? 'Ihre Antwort' : 'Your answer', style: const TextStyle(color: Colors.white60, fontSize: 12)),
          const SizedBox(height: 6),
          TextField(
            controller: _answer,
            minLines: 3,
            maxLines: 6,
            style: const TextStyle(color: Colors.white),
            decoration: InputDecoration(
              filled: true,
              fillColor: const Color(0xFF111827),
              contentPadding: const EdgeInsets.all(12),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: const BorderSide(color: Color(0xFF374151)),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: const BorderSide(color: Color(0xFF374151)),
              ),
            ),
          ),
          if (fileName != null) ...[
            const SizedBox(height: 8),
            Row(
              children: [
                const Icon(Icons.attach_file_rounded, color: Colors.white70, size: 16),
                const SizedBox(width: 4),
                Expanded(
                  child: Text(fileName, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white70, fontSize: 12.5)),
                ),
                GestureDetector(
                  onTap: () => setState(() => _file = null),
                  child: const Icon(Icons.close_rounded, color: Colors.white54, size: 18),
                ),
              ],
            ),
          ],
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: _sending ? null : _pickFile,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: Colors.white,
                    side: const BorderSide(color: Color(0xFF7F1D1D)),
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  child: Text(
                    isDe ? '📷 Foto oder Datei anhängen' : '📷 Attach photo or file',
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: ElevatedButton(
                  onPressed: _sending ? null : _send,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFFB91C1C),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  child: _sending
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                      : Text(isDe ? 'Antwort senden' : 'Send answer', style: const TextStyle(fontWeight: FontWeight.w900)),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
