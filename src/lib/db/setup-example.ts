import { approxTokens } from "@/lib/ingest/chunker";
import type { Locale } from "@/stores/prefs";
import { addChunk } from "./chunks";
import { createDeck, createFlashcard } from "./flashcards";
import { db } from "./schema";
import { saveSourceBlob } from "./source-blobs";
import { createSource } from "./sources";
import { createWorkspace } from "./workspaces";

const EXAMPLE_ID = "ws_setup_qft";
const COLOR = "#B8601C";

// The five answers also form the reading, so every card is grounded in its source.
const example = {
  tr: {
    name: "Kuantum Alan Teorisi",
    title: "Alanlardan fotonlara",
    deck: "Beş temel kavram",
    cards: [
      {
        question: "Fizikte alan nedir?",
        answer: "Alan, uzayın her noktasına bir değer atayan fiziksel bir büyüklüktür. Örneğin bir odadaki sıcaklığı her noktada ölçerek bir sıcaklık alanı elde edebiliriz.",
      },
      {
        question: "Kuantum alan teorisinde bir parçacık neyi temsil eder?",
        answer: "Kuantum alan teorisinde parçacık, bir alanın kuantumlu uyarımıdır. Bir elektron, elektron alanının bir uyarımıdır.",
      },
      {
        question: "Foton hangi alanın kuantumudur?",
        answer: "Foton, elektromanyetik alanın bir kuantumudur. Işık ile madde arasındaki enerji alışverişini fotonlarla açıklayabiliriz.",
      },
      {
        question: "Bir atom foton yaydığında atomun enerjisi nasıl değişir?",
        answer: "Uyarılmış bir atom foton yayarak daha düşük bir enerji düzeyine geçer. Atomun geri tepmesini ihmal edersek fotonun enerjisi, iki düzeyin enerji farkına eşittir.",
      },
      {
        question: "Kuantum alan teorisinde vakum ne anlama gelir?",
        answer: "Vakum, alanların en düşük enerjili hâlidir. Bu durumda da alanlar vardır.",
      },
    ],
  },
  en: {
    name: "Quantum Field Theory",
    title: "From fields to photons",
    deck: "Five core concepts",
    cards: [
      {
        question: "What is a field in physics?",
        answer: "A field assigns a physical quantity to each point in space. For example, measuring the temperature at every point in a room gives us a temperature field.",
      },
      {
        question: "What does a particle represent in quantum field theory?",
        answer: "In quantum field theory, a particle is a quantized excitation of a field. An electron is an excitation of the electron field.",
      },
      {
        question: "A photon is a quantum of which field?",
        answer: "A photon is a quantum of the electromagnetic field. Photons help us describe how light and matter exchange energy.",
      },
      {
        question: "How does the energy of an atom change when it emits a photon?",
        answer: "An excited atom moves to a lower energy level when it emits a photon. If we neglect the recoil of the atom, the energy of the photon equals the difference between the two levels.",
      },
      {
        question: "What does vacuum mean in quantum field theory?",
        answer: "The vacuum is the lowest energy state of the fields. The fields still exist in this state.",
      },
    ],
  },
};

export async function addSetupExample(locale: Locale): Promise<void> {
  const { name, title, deck, cards } = example[locale];
  const text = cards.map(({ answer }) => answer).join("\n\n");
  const blob = new Blob([text], { type: "text/plain" });

  await db.transaction(
    "rw",
    [db.workspaces, db.sources, db.sourceBlobs, db.chunks, db.decks, db.flashcards],
    async () => {
      // Checking inside the transaction also guards against two open setup tabs.
      if (await db.workspaces.get(EXAMPLE_ID)) return;
      const { id: workspaceId } = await createWorkspace({
        id: EXAMPLE_ID, name, color: COLOR, initials: "Q",
      });
      const { id: sourceId } = await createSource({
        workspaceId, type: "txt", title, byteSize: blob.size, ingestStatus: "ready",
      });
      await saveSourceBlob(sourceId, blob, { contentType: blob.type });
      const { id: chunkId } = await addChunk({
        workspaceId, sourceId, index: 0, text, tokenCount: approxTokens(text),
      });
      const { id: deckId } = await createDeck({
        workspaceId, name: deck, color: COLOR, langMode: locale,
      });
      for (const card of cards) {
        await createFlashcard({
          workspaceId, deckId, sourceId, chunkId, ...card, langMode: locale,
        });
      }
    },
  );
}
