import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../../../../../../core/theme/app_colors.dart';
import '../../../../../../core/widgets/app_snackbar.dart';
import '../../../../../../services/api_service.dart';
import '../../models/bank_model.dart';

bool isValidIbanMod97(String raw) {
  final iban = raw.toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '');
  if (!RegExp(r'^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$').hasMatch(iban)) return false;
  if (iban.startsWith('DE') && iban.length != 22) return false;
  final rearranged = iban.substring(4) + iban.substring(0, 4);
  int rem = 0;
  for (int i = 0; i < rearranged.length; i++) {
    final code = rearranged.codeUnitAt(i);
    if (code >= 48 && code <= 57) {
      rem = (rem * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      rem = (rem * 100 + (code - 55)) % 97;
    } else {
      return false;
    }
  }
  return rem == 1;
}

Future<BankAccountSlotModel?> showBankAddAccountSheet({
  required BuildContext context,
  required String clientId,
  required bool isDe,
}) async {
  final picker = ImagePicker();
  final ibanCtrl = TextEditingController();
  final labelCtrl = TextEditingController();
  int selectedTab = 0;
  bool scanning = false;
  bool saving = false;
  String? errorText;
  String detectedBank = '';
  String detectedBic = '';
  String? scanNote;

  Future<void> scanCard(ImageSource src, StateSetter setModal) async {
    final photo = await picker.pickImage(source: src, imageQuality: 90);
    if (photo == null) return;
    setModal(() {
      selectedTab = 1;
      scanning = true;
      scanNote = null;
      errorText = null;
    });
    final bytes = await photo.readAsBytes();
    final res = await ApiService.scanBankCardImage(bytes: bytes, filename: photo.name);
    final iban = (res['iban'] ?? '').toString().trim();
    final bank = (res['bank_name'] ?? '').toString().trim();
    final bic = (res['bic'] ?? '').toString().trim();
    setModal(() {
      scanning = false;
      if (iban.isNotEmpty) {
        ibanCtrl.text = iban;
        if (labelCtrl.text.trim().isEmpty && bank.isNotEmpty) labelCtrl.text = bank;
        detectedBank = bank;
        detectedBic = bic;
        scanNote = isDe ? 'IBAN erkannt ✓' : 'IBAN detected ✓';
      } else {
        scanNote = isDe ? 'IBAN nicht klar erkannt – bitte manuell eingeben.' : 'Could not detect IBAN clearly.';
      }
    });
  }

  final created = await showModalBottomSheet<BankAccountSlotModel>(
    context: context,
    isScrollControlled: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setModal) => Padding(
        padding: EdgeInsets.only(left: 20, right: 20, top: 20, bottom: MediaQuery.of(ctx).viewInsets.bottom + 24),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                isDe ? 'Bankkonto hinzufügen' : 'Add bank account',
                style: const TextStyle(color: AppColors.textPrimary, fontSize: 18, fontWeight: FontWeight.w900),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: ChoiceChip(
                      label: Text(isDe ? 'IBAN eingeben' : 'Enter IBAN'),
                      selected: selectedTab == 0,
                      onSelected: (_) => setModal(() => selectedTab = 0),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: ChoiceChip(
                      label: Text(isDe ? 'Karte fotografieren' : 'Photograph card'),
                      selected: selectedTab == 1,
                      onSelected: (_) => setModal(() => selectedTab = 1),
                    ),
                  ),
                ],
              ),
              if (selectedTab == 1) ...[
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: scanning ? null : () => scanCard(ImageSource.camera, setModal),
                        icon: const Icon(Icons.camera_alt_rounded, size: 16),
                        label: Text(isDe ? 'Kamera' : 'Camera'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: scanning ? null : () => scanCard(ImageSource.gallery, setModal),
                        icon: const Icon(Icons.photo_library_rounded, size: 16),
                        label: Text(isDe ? 'Galerie' : 'Gallery'),
                      ),
                    ),
                  ],
                ),
                if (scanning)
                  const Padding(
                    padding: EdgeInsets.all(10),
                    child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
                  ),
                if (scanNote != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(scanNote!, style: const TextStyle(fontSize: 12, color: AppColors.primary, fontWeight: FontWeight.w700)),
                  ),
              ],
              const SizedBox(height: 14),
              TextField(
                controller: ibanCtrl,
                textCapitalization: TextCapitalization.characters,
                decoration: const InputDecoration(
                  labelText: 'IBAN',
                  hintText: 'DE00 0000 0000 0000 0000 00',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: labelCtrl,
                decoration: InputDecoration(
                  labelText: isDe ? 'Bezeichnung (optional)' : 'Label (optional)',
                  hintText: isDe ? 'z. B. Geschäftskonto' : 'e.g. business account',
                  border: const OutlineInputBorder(),
                ),
              ),
              if (errorText != null) ...[
                const SizedBox(height: 8),
                Text(errorText!, style: const TextStyle(color: AppColors.error, fontSize: 12, fontWeight: FontWeight.w600)),
              ],
              const SizedBox(height: 18),
              ElevatedButton(
                onPressed: saving || scanning
                    ? null
                    : () async {
                        final rawIban = ibanCtrl.text.trim();
                        if (!isValidIbanMod97(rawIban)) {
                          setModal(() => errorText = isDe
                              ? 'Ungültige IBAN (ISO 13616 Prüfsumme fehlgeschlagen).'
                              : 'Invalid IBAN (ISO 13616 mod-97 check failed).');
                          return;
                        }
                        setModal(() {
                          saving = true;
                          errorText = null;
                        });
                        final res = await ApiService.createBankAccount(
                          clientId: clientId,
                          iban: rawIban,
                          label: labelCtrl.text.trim(),
                          bankName: detectedBank,
                          bic: detectedBic,
                        );
                        if (!ctx.mounted) return;
                        if (res['success'] == true && res['account'] is Map<String, dynamic>) {
                          Navigator.pop(ctx, BankAccountSlotModel.fromJson(res['account'] as Map<String, dynamic>));
                        } else {
                          setModal(() {
                            saving = false;
                            errorText = (res['error'] ?? 'Could not save bank account.').toString();
                          });
                        }
                      },
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                child: saving
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : Text(isDe ? 'Konto hinzufügen' : 'Add account', style: const TextStyle(fontWeight: FontWeight.w800)),
              ),
            ],
          ),
        ),
      ),
    ),
  );

  if (created != null && context.mounted) {
    AppSnackbar.success(context, isDe ? 'Bankkonto gespeichert' : 'Bank account saved');
  }
  return created;
}
