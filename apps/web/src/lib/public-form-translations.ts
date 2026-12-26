import type { FormLanguage } from "@form-forge/form-schema";
import type { PublicFormMessages } from "./public-form-messages";

export const publicFormTranslations: Record<
  Exclude<FormLanguage, "en" | "ru">,
  PublicFormMessages
> = {
  es: {
    full: "sin plazas",
    originalOptionFull:
      "No quedan plazas para la opción original. Revisa tus respuestas y vuelve a enviarlas.",
    optionFull: "No quedan plazas para esta opción. Elige otra.",
    closed: "Este formulario ya no acepta respuestas.",
    opens: (date) => `Podrás responder a partir del ${date}.`,
    unavailable: "Este formulario no está disponible.",
    rateLimited: "Demasiados intentos de envío. Vuelve a intentarlo más tarde.",
    retryFailed: "No se pudo repetir el envío. Inténtalo de nuevo.",
    poweredBy: "Creado con",
    prefilledAnswer:
      "El enlace preseleccionó una respuesta. Su valor aparece en la URL. Puedes cambiarla.",
    theme: {
      group: "Tema de color",
      system: "Tema del sistema",
      light: "Tema claro",
      dark: "Tema oscuro",
    },
    savedResponse: "Respuesta guardada",
    incompatible:
      "Hay respuestas guardadas para otra versión publicada. No se pueden recuperar en esta versión.",
    deleteIncompatible: "Eliminar las respuestas de la otra versión",
    pending: (date) =>
      `Hay respuestas guardadas del ${date}. Recupéralas o descártalas para continuar.`,
    resume: "Recuperar borrador",
    discard: "Descartar borrador",
    tabConflict:
      "La respuesta guardada cambió en otra pestaña. Puede que se haya descartado o enviado. La copia automática está en pausa y tus respuestas actuales siguen aquí.",
    useSaved: "Usar respuestas guardadas",
    keepMine: "Conservar mis respuestas",
    saveOnDevice: "Guardar respuestas en este dispositivo",
    savingDescription:
      "Opcional. Las respuestas se conservan en este navegador hasta 7 días desde el último guardado. Cualquiera que use este perfil puede acceder a ellas. Solo se envían al servidor cuando envías el formulario.",
    savingChanges: "Guardando cambios…",
    savedAt: (date) => `Guardado en este dispositivo el ${date}.`,
    savingActive: "El guardado está activado.",
    savingConfirmation:
      "Espera a que se confirme el guardado. Si el navegador se cierra antes, podrías perder los últimos cambios.",
    deleteSaved: "Eliminar respuestas guardadas",
    unknownOutcome:
      "No se sabe si se recibió la respuesta anterior. Al reintentar se usan las respuestas originales y la misma clave, aunque hayas editado el formulario.",
    retryOriginal: "Reintentar el envío original",
    startNew: "Iniciar otro intento",
    discardWarning:
      "Puede que el servidor ya haya aceptado la respuesta. Si la descartas, no podrás reintentar el envío original. Enviar con otra clave podría crear una segunda respuesta.",
    confirmDiscard: "Confirmar descarte",
    cancelDiscard: "Cancelar descarte",
    newAttemptWarning:
      "Puede que el servidor ya haya aceptado la respuesta anterior. Un intento nuevo usa otra clave y podría crear una segunda respuesta. Confirma para usar tus respuestas actuales.",
    confirmNew: "Confirmar nuevo intento",
    cancel: "Cancelar",
    draftTooLarge: "Se eliminó un borrador demasiado grande.",
    draftDamaged: "Se eliminó un borrador dañado.",
    draftUnsupported: "Se eliminó un borrador con un formato incompatible.",
    draftExpired: "Se eliminó un borrador tras siete días.",
    storageError:
      "El almacenamiento local está lleno o no está disponible. Los últimos cambios no se guardaron. Puedes desactivar el guardado y continuar.",
    changedAttempt:
      "Para enviar cambios, reintenta el envío original o inicia otro intento de forma explícita.",
    removeError:
      "No se pudo eliminar la respuesta. Puede que el almacenamiento no esté disponible o que la respuesta haya cambiado en otra pestaña.",
    invalidAttempt:
      "El intento guardado no es compatible con esta versión y no se recuperó. Descártalo para continuar.",
    omittedAnswers:
      "Se omitieron las respuestas no válidas o de campos ocultos. Revisa el formulario antes de enviarlo.",
    removedInAnotherTab:
      "La respuesta guardada se eliminó o caducó en otra pestaña.",
    discardError:
      "No se pudo eliminar la respuesta guardada. Puede que el almacenamiento no esté disponible o que otra pestaña la haya cambiado. Selecciona «Usar respuestas guardadas» para ver la versión actual.",
    resolveDraft:
      "Recupera o descarta la respuesta guardada antes de enviar el formulario.",
    retryNotSaved:
      "No se pudo guardar el intento. Resuelve el problema de almacenamiento antes de reintentar.",
    formChanged:
      "El formulario cambió mientras se preparaba el envío. Inténtalo de nuevo.",
    attemptNotSaved:
      "No se pudo guardar el intento. Desactiva el guardado para enviar sin recuperación al recargar y vuelve a intentarlo.",
    submittedCleanupError:
      "Tu respuesta se envió, pero no se pudo eliminar la copia local. Borra los datos del sitio en este dispositivo cuando el almacenamiento vuelva a estar disponible.",
  },
  de: {
    full: "ausgebucht",
    originalOptionFull:
      "Die ursprüngliche Option ist ausgebucht. Prüfe deine Antworten und sende sie erneut.",
    optionFull: "Diese Option ist ausgebucht. Wähle eine andere Option.",
    closed: "Dieses Formular nimmt keine Antworten mehr an.",
    opens: (date) => `Antworten sind ab ${date} möglich.`,
    unavailable: "Dieses Formular ist nicht verfügbar.",
    rateLimited:
      "Zu viele Sendeversuche. Bitte versuchen Sie es später erneut.",
    retryFailed:
      "Der erneute Versand ist fehlgeschlagen. Bitte versuchen Sie es erneut.",
    poweredBy: "Erstellt mit",
    prefilledAnswer:
      "Der Link hat eine Antwort vorausgewählt. Der Wert steht in der URL. Sie können die Antwort ändern.",
    theme: {
      group: "Farbschema",
      system: "Systemeinstellung",
      light: "Helles Farbschema",
      dark: "Dunkles Farbschema",
    },
    savedResponse: "Gespeicherte Antwort",
    incompatible:
      "Es gibt gespeicherte Antworten für eine andere veröffentlichte Version. Sie können hier nicht wiederhergestellt werden.",
    deleteIncompatible: "Antworten der anderen Version löschen",
    pending: (date) =>
      `Gespeicherte Antworten vom ${date}. Setzen Sie den Entwurf fort oder verwerfen Sie ihn.`,
    resume: "Entwurf fortsetzen",
    discard: "Entwurf verwerfen",
    tabConflict:
      "Die gespeicherte Antwort wurde in einem anderen Tab geändert, verworfen oder gesendet. Das automatische Speichern pausiert. Ihre aktuellen Antworten bleiben erhalten.",
    useSaved: "Gespeicherte Antworten verwenden",
    keepMine: "Meine Antworten behalten",
    saveOnDevice: "Antworten auf diesem Gerät speichern",
    savingDescription:
      "Optional. Antworten bleiben nach dem letzten Speichern bis zu 7 Tage in diesem Browser. Alle Personen mit Zugriff auf das Browserprofil können sie sehen. Erst beim Absenden gelangen sie an den Server.",
    savingChanges: "Änderungen werden gespeichert…",
    savedAt: (date) => `Auf diesem Gerät gespeichert am ${date}.`,
    savingActive: "Speichern ist aktiv.",
    savingConfirmation:
      "Warten Sie auf die Bestätigung. Wird der Browser vorher geschlossen, können die letzten Änderungen verloren gehen.",
    deleteSaved: "Gespeicherte Antworten löschen",
    unknownOutcome:
      "Es ist unklar, ob die vorige Antwort angekommen ist. Der erneute Versand verwendet dieselben Antworten und denselben Schlüssel, auch wenn Sie das Formular geändert haben.",
    retryOriginal: "Ursprüngliche Antwort erneut senden",
    startNew: "Neuen Versuch starten",
    discardWarning:
      "Der Server hat die vorige Antwort möglicherweise angenommen. Durch das Verwerfen entfällt die Möglichkeit, diese Antwort mit demselben Schlüssel erneut zu senden. Ein neuer Schlüssel könnte eine zweite Antwort erzeugen.",
    confirmDiscard: "Verwerfen bestätigen",
    cancelDiscard: "Verwerfen abbrechen",
    newAttemptWarning:
      "Der Server hat die vorige Antwort möglicherweise angenommen. Ein neuer Versuch verwendet einen neuen Schlüssel und kann eine zweite Antwort erzeugen. Bestätigen Sie, um Ihre aktuellen Antworten zu verwenden.",
    confirmNew: "Neuen Versuch bestätigen",
    cancel: "Abbrechen",
    draftTooLarge: "Ein zu großer Entwurf wurde entfernt.",
    draftDamaged: "Ein beschädigter Entwurf wurde entfernt.",
    draftUnsupported:
      "Ein Entwurf mit einem nicht unterstützten Format wurde entfernt.",
    draftExpired: "Ein abgelaufener Entwurf wurde nach sieben Tagen entfernt.",
    storageError:
      "Der lokale Speicher ist nicht verfügbar oder voll. Die letzten Änderungen wurden nicht gespeichert. Sie können ohne automatisches Speichern fortfahren.",
    changedAttempt:
      "Senden Sie die ursprünglichen Antworten erneut oder beginnen Sie ausdrücklich einen neuen Versuch, um geänderte Antworten zu senden.",
    removeError:
      "Die gespeicherte Antwort konnte nicht gelöscht werden. Der Speicher ist möglicherweise nicht verfügbar oder ein anderer Tab hat sie geändert.",
    invalidAttempt:
      "Der gespeicherte Versuch passt nicht zu dieser Version und wurde nicht wiederhergestellt. Verwerfen Sie ihn, um fortzufahren.",
    omittedAnswers:
      "Ungültige Antworten und Antworten auf ausgeblendete Fragen wurden weggelassen. Prüfen Sie das Formular vor dem Absenden.",
    removedInAnotherTab:
      "Die gespeicherte Antwort ist abgelaufen oder wurde in einem anderen Tab entfernt.",
    discardError:
      "Die gespeicherte Antwort konnte nicht gelöscht werden. Der Speicher ist möglicherweise nicht verfügbar oder ein anderer Tab hat sie geändert. Wählen Sie „Gespeicherte Antworten verwenden“, um den aktuellen Stand anzusehen.",
    resolveDraft:
      "Setzen Sie die gespeicherte Antwort fort oder verwerfen Sie sie vor dem Absenden.",
    retryNotSaved:
      "Der Versuch konnte nicht gespeichert werden. Beheben Sie das Speicherproblem vor dem erneuten Versand.",
    formChanged:
      "Das Formular hat sich während der Vorbereitung geändert. Bitte versuchen Sie es erneut.",
    attemptNotSaved:
      "Der Sendeversuch konnte nicht gespeichert werden. Schalten Sie das Speichern aus, um ohne Wiederherstellung nach dem Neuladen zu senden.",
    submittedCleanupError:
      "Ihre Antwort wurde gesendet, ihre lokale Kopie konnte aber nicht gelöscht werden. Entfernen Sie die Websitedaten auf diesem Gerät, sobald der Speicher wieder verfügbar ist.",
  },
  fr: {
    full: "complet",
    originalOptionFull:
      "L’option initiale est complète. Vérifiez vos réponses et renvoyez le formulaire.",
    optionFull:
      "Il ne reste aucune place pour cette option. Choisissez-en une autre.",
    closed: "Ce formulaire n’accepte plus de réponses.",
    opens: (date) => `Vous pourrez répondre à partir du ${date}.`,
    unavailable: "Ce formulaire est indisponible.",
    rateLimited: "Trop de tentatives d’envoi. Réessayez plus tard.",
    retryFailed: "Le nouvel envoi a échoué. Réessayez.",
    poweredBy: "Créé avec",
    prefilledAnswer:
      "Le lien a présélectionné une réponse. Sa valeur figure dans l’URL. Vous pouvez la modifier.",
    theme: {
      group: "Thème de couleurs",
      system: "Thème du système",
      light: "Thème clair",
      dark: "Thème sombre",
    },
    savedResponse: "Réponse enregistrée",
    incompatible:
      "Des réponses à une autre version publiée sont enregistrées. Elles ne peuvent pas être restaurées dans cette version.",
    deleteIncompatible: "Supprimer les réponses de l’autre version",
    pending: (date) =>
      `Des réponses du ${date} sont enregistrées. Reprenez ou supprimez le brouillon pour continuer.`,
    resume: "Reprendre le brouillon",
    discard: "Supprimer le brouillon",
    tabConflict:
      "La réponse enregistrée a changé dans un autre onglet. Elle a pu être supprimée ou envoyée. L’enregistrement automatique est en pause et vos réponses actuelles sont toujours là.",
    useSaved: "Utiliser les réponses enregistrées",
    keepMine: "Conserver mes réponses",
    saveOnDevice: "Enregistrer les réponses sur cet appareil",
    savingDescription:
      "Facultatif. Les réponses restent dans ce navigateur jusqu’à 7 jours après le dernier enregistrement. Toute personne accédant à ce profil peut les consulter. Elles sont transmises au serveur lors de l’envoi du formulaire.",
    savingChanges: "Enregistrement des modifications…",
    savedAt: (date) => `Enregistré sur cet appareil le ${date}.`,
    savingActive: "L’enregistrement est activé.",
    savingConfirmation:
      "Attendez la confirmation de l’enregistrement. Si le navigateur se ferme avant, les dernières modifications peuvent être perdues.",
    deleteSaved: "Supprimer les réponses enregistrées",
    unknownOutcome:
      "On ignore si la réponse précédente a été reçue. Le nouvel envoi utilise les réponses d’origine et la même clé, même si vous avez modifié le formulaire.",
    retryOriginal: "Renvoyer la réponse d’origine",
    startNew: "Commencer une nouvelle tentative",
    discardWarning:
      "Le serveur a peut-être déjà accepté la réponse. En la supprimant, vous perdez la possibilité de la renvoyer avec la même clé. Avec une nouvelle clé, vous pourriez créer une seconde réponse.",
    confirmDiscard: "Confirmer la suppression",
    cancelDiscard: "Annuler la suppression",
    newAttemptWarning:
      "Le serveur a peut-être déjà accepté la réponse précédente. Une nouvelle tentative utilise une nouvelle clé et pourrait créer une seconde réponse. Confirmez pour utiliser vos réponses actuelles.",
    confirmNew: "Confirmer la nouvelle tentative",
    cancel: "Annuler",
    draftTooLarge: "Un brouillon trop volumineux a été supprimé.",
    draftDamaged: "Un brouillon endommagé a été supprimé.",
    draftUnsupported: "Un brouillon au format incompatible a été supprimé.",
    draftExpired: "Un brouillon expiré a été supprimé après sept jours.",
    storageError:
      "Le stockage local est indisponible ou plein. Vos dernières modifications n’ont pas été enregistrées. Vous pouvez désactiver l’enregistrement et continuer.",
    changedAttempt:
      "Renvoyez la réponse d’origine ou commencez une nouvelle tentative pour envoyer vos modifications.",
    removeError:
      "Impossible de supprimer la réponse enregistrée. Le stockage est peut-être indisponible ou un autre onglet a modifié la réponse.",
    invalidAttempt:
      "La tentative enregistrée est incompatible avec cette version et n’a pas été restaurée. Supprimez-la pour continuer.",
    omittedAnswers:
      "Les réponses non valides ou liées à des champs masqués ont été ignorées. Relisez le formulaire avant de l’envoyer.",
    removedInAnotherTab:
      "La réponse enregistrée a expiré ou a été supprimée dans un autre onglet.",
    discardError:
      "Impossible de supprimer la réponse enregistrée. Le stockage est peut-être indisponible ou un autre onglet a modifié la réponse. Choisissez « Utiliser les réponses enregistrées » pour consulter la version actuelle.",
    resolveDraft: "Reprenez ou supprimez la réponse enregistrée avant l’envoi.",
    retryNotSaved:
      "La tentative n’a pas pu être enregistrée. Résolvez le problème de stockage avant de réessayer.",
    formChanged:
      "Le formulaire a changé pendant la préparation de l’envoi. Réessayez.",
    attemptNotSaved:
      "La tentative n’a pas pu être enregistrée. Désactivez l’enregistrement pour envoyer sans possibilité de reprise après rechargement, puis réessayez.",
    submittedCleanupError:
      "Votre réponse a été envoyée, mais sa copie locale n’a pas pu être supprimée. Effacez les données du site sur cet appareil quand le stockage sera de nouveau disponible.",
  },
  ja: {
    full: "満席",
    originalOptionFull:
      "最初の選択肢は満席です。回答を確認して再送信してください。",
    optionFull: "この選択肢は満席です。別の選択肢を選んでください。",
    closed: "このフォームの回答受付は終了しました。",
    opens: (date) => `${date}から回答を受け付けます。`,
    unavailable: "このフォームは利用できません。",
    rateLimited: "送信回数が上限に達しました。時間をおいてお試しください。",
    retryFailed: "再送信できませんでした。もう一度お試しください。",
    poweredBy: "使用サービス：",
    prefilledAnswer:
      "リンクから回答が入力されています。値はURLに表示されています。回答は変更できます。",
    theme: {
      group: "配色テーマ",
      system: "システム設定",
      light: "ライトテーマ",
      dark: "ダークテーマ",
    },
    savedResponse: "保存済みの回答",
    incompatible:
      "別の公開バージョンの回答が保存されています。このバージョンには復元できません。",
    deleteIncompatible: "別のバージョンの回答を削除",
    pending: (date) =>
      `${date}に保存された回答があります。続行するには、下書きを再開するか破棄してください。`,
    resume: "下書きを再開",
    discard: "下書きを破棄",
    tabConflict:
      "保存済みの回答が別のタブで変更、破棄、または送信されました。自動保存は一時停止中です。このタブで入力した回答はそのまま残っています。",
    useSaved: "保存済みの回答を使う",
    keepMine: "入力中の回答を残す",
    saveOnDevice: "この端末に回答を保存する",
    savingDescription:
      "任意の設定です。回答は最後の保存から最長7日間、このブラウザーに残ります。同じブラウザープロファイルを使う人は閲覧できます。回答はフォームを送信した時点でサーバーに送られます。",
    savingChanges: "変更を保存中…",
    savedAt: (date) => `${date}にこの端末に保存しました。`,
    savingActive: "自動保存が有効です。",
    savingConfirmation:
      "保存完了の表示をお待ちください。その前にブラウザーを閉じると、最後の変更が失われることがあります。",
    deleteSaved: "保存済みの回答を削除",
    unknownOutcome:
      "前回の送信結果が不明です。フォームを編集していても、再送信には元の回答と同じキーが使われます。",
    retryOriginal: "元の回答を再送信",
    startNew: "新しい送信を開始",
    discardWarning:
      "前回の回答がすでに受理されている可能性があります。下書きを破棄すると元の送信を再試行できません。新しいキーで送ると回答が重複することがあります。",
    confirmDiscard: "破棄する",
    cancelDiscard: "破棄をキャンセル",
    newAttemptWarning:
      "前回の回答がすでに受理されている可能性があります。新しい送信では別のキーを使うため、回答が重複することがあります。確認すると現在の回答を使用します。",
    confirmNew: "新しい送信を確定",
    cancel: "キャンセル",
    draftTooLarge: "容量が大きすぎる下書きを削除しました。",
    draftDamaged: "破損した下書きを削除しました。",
    draftUnsupported: "対応していない形式の下書きを削除しました。",
    draftExpired: "7日間の保存期限を過ぎた下書きを削除しました。",
    storageError:
      "ブラウザーのストレージが使えないか、空き容量がありません。最後の変更は保存されませんでした。保存をオフにすると入力を続けられます。",
    changedAttempt:
      "変更した回答を送信するには、新しい送信を開始してください。元の回答の再送信も可能です。",
    removeError:
      "保存済みの回答を削除できませんでした。ストレージが使えないか、別のタブで回答が変更された可能性があります。",
    invalidAttempt:
      "保存済みの送信はこのバージョンと互換性がないため、復元できませんでした。続行するには破棄してください。",
    omittedAnswers:
      "無効な回答や非表示の項目の回答を除外しました。送信前に入力内容をご確認ください。",
    removedInAnotherTab:
      "保存済みの回答が別のタブで削除されたか、保存期限が過ぎました。",
    discardError:
      "保存済みの回答を削除できませんでした。ストレージが使えないか、別のタブで変更された可能性があります。「保存済みの回答を使う」を選ぶと現在の内容を確認できます。",
    resolveDraft: "送信前に、保存済みの回答を再開するか破棄してください。",
    retryNotSaved:
      "送信の試行を保存できませんでした。ストレージの問題を解消してから再試行してください。",
    formChanged:
      "送信の準備中にフォームが変更されました。もう一度お試しください。",
    attemptNotSaved:
      "送信の試行を保存できませんでした。再読み込み後の復元を使わずに送るには、保存をオフにしてもう一度お試しください。",
    submittedCleanupError:
      "回答は送信されましたが、端末のコピーを削除できませんでした。ストレージが利用できるようになったら、この端末のサイトデータを削除してください。",
  },
  "pt-BR": {
    full: "sem vagas",
    originalOptionFull:
      "Não há mais vagas para a opção original. Confira suas respostas e envie novamente.",
    optionFull: "Não há mais vagas para esta opção. Escolha outra.",
    closed: "Este formulário não aceita mais respostas.",
    opens: (date) => `O formulário aceitará respostas a partir de ${date}.`,
    unavailable: "Este formulário está indisponível.",
    rateLimited: "Muitas tentativas de envio. Tente novamente mais tarde.",
    retryFailed: "Não foi possível reenviar. Tente novamente.",
    poweredBy: "Criado com",
    prefilledAnswer:
      "O link preencheu uma resposta. O valor aparece na URL. Você pode alterar a resposta.",
    theme: {
      group: "Tema de cores",
      system: "Tema do sistema",
      light: "Tema claro",
      dark: "Tema escuro",
    },
    savedResponse: "Resposta salva",
    incompatible:
      "Há respostas salvas para outra versão publicada. Elas não podem ser restauradas nesta versão.",
    deleteIncompatible: "Excluir respostas da outra versão",
    pending: (date) =>
      `Há respostas salvas de ${date}. Retome ou descarte o rascunho para continuar.`,
    resume: "Retomar rascunho",
    discard: "Descartar rascunho",
    tabConflict:
      "A resposta salva mudou em outra aba. Ela pode ter sido descartada ou enviada. O salvamento automático está pausado e suas respostas atuais continuam aqui.",
    useSaved: "Usar respostas salvas",
    keepMine: "Manter minhas respostas",
    saveOnDevice: "Salvar respostas neste dispositivo",
    savingDescription:
      "Opcional. As respostas ficam neste navegador por até 7 dias após o último salvamento. Quem usa este perfil pode acessá-las. Elas só são enviadas ao servidor ao enviar o formulário.",
    savingChanges: "Salvando alterações…",
    savedAt: (date) => `Salvo neste dispositivo em ${date}.`,
    savingActive: "O salvamento está ativo.",
    savingConfirmation:
      "Aguarde a confirmação do salvamento. Se o navegador fechar antes disso, as últimas alterações podem ser perdidas.",
    deleteSaved: "Excluir respostas salvas",
    unknownOutcome:
      "O resultado do envio anterior é desconhecido. O reenvio usa as respostas originais e a mesma chave, mesmo que você tenha editado o formulário.",
    retryOriginal: "Reenviar a resposta original",
    startNew: "Iniciar nova tentativa",
    discardWarning:
      "O servidor pode já ter aceitado a resposta. Descartar remove a opção de reenviar com a mesma chave. Enviar com outra chave pode criar uma segunda resposta.",
    confirmDiscard: "Confirmar descarte",
    cancelDiscard: "Cancelar descarte",
    newAttemptWarning:
      "O servidor pode já ter aceitado a resposta anterior. Uma nova tentativa usa outra chave e pode criar uma segunda resposta. Confirme para usar as respostas atuais.",
    confirmNew: "Confirmar nova tentativa",
    cancel: "Cancelar",
    draftTooLarge: "Um rascunho grande demais foi removido.",
    draftDamaged: "Um rascunho danificado foi removido.",
    draftUnsupported: "Um rascunho em formato incompatível foi removido.",
    draftExpired: "Um rascunho expirado foi removido após sete dias.",
    storageError:
      "O armazenamento local está indisponível ou cheio. As últimas alterações não foram salvas. Você pode desativar o salvamento e continuar.",
    changedAttempt:
      "Reenvie a resposta original ou inicie uma nova tentativa para enviar as respostas alteradas.",
    removeError:
      "Não foi possível remover a resposta salva. O armazenamento pode estar indisponível ou a resposta pode ter mudado em outra aba.",
    invalidAttempt:
      "A tentativa salva é incompatível com esta versão e não foi restaurada. Descarte-a para continuar.",
    omittedAnswers:
      "Respostas inválidas ou de campos ocultos foram omitidas. Revise o formulário antes de enviar.",
    removedInAnotherTab:
      "A resposta salva foi removida em outra aba ou expirou.",
    discardError:
      "Não foi possível remover a resposta salva. O armazenamento pode estar indisponível ou outra aba pode ter alterado a resposta. Escolha «Usar respostas salvas» para consultar a versão atual.",
    resolveDraft:
      "Retome ou descarte a resposta salva antes de enviar o formulário.",
    retryNotSaved:
      "Não foi possível salvar a tentativa. Resolva o problema de armazenamento antes de tentar novamente.",
    formChanged:
      "O formulário mudou durante a preparação do envio. Tente novamente.",
    attemptNotSaved:
      "Não foi possível salvar a tentativa. Desative o salvamento para enviar sem recuperação após recarregar e tente novamente.",
    submittedCleanupError:
      "Sua resposta foi enviada, mas não foi possível remover a cópia local. Exclua os dados do site neste dispositivo quando o armazenamento voltar a funcionar.",
  },
};
