import { useRef, useState } from "react";

export default function OtpInput({
  onComplete,
  disabled = false,
}) {
  const [digits, setDigits] = useState(
    Array(6).fill("")
  );

  const inputs = useRef([]);

  function updateDigits(next) {
    setDigits(next);

    if (next.every((digit) => digit !== "")) {
      onComplete?.(next.join(""));
    }
  }

  function fillDigits(value, index) {
    const numbers = value.replace(/\D/g, "");

    if (!numbers) return;

    const next = [...digits];
    const start = numbers.length === 6 ? 0 : index;

    const count = Math.min(
      numbers.length,
      6 - start
    );

    for (let i = 0; i < count; i++) {
      next[start + i] = numbers[i];
    }

    updateDigits(next);

    const nextIndex = Math.min(start + count, 5);
    inputs.current[nextIndex]?.focus();
  }

  function handleChange(event, index) {
    const value = event.target.value;

    if (value === "") {
      const next = [...digits];
      next[index] = "";
      setDigits(next);
      return;
    }

    fillDigits(value, index);
  }

  function handleKeyDown(event, index) {
    if (event.key === "Backspace") {
      event.preventDefault();

      const next = [...digits];

      if (next[index]) {
        next[index] = "";
      } else if (index > 0) {
        next[index - 1] = "";
        inputs.current[index - 1]?.focus();
      }

      setDigits(next);
    }

    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      inputs.current[index - 1]?.focus();
    }

    if (event.key === "ArrowRight" && index < 5) {
      event.preventDefault();
      inputs.current[index + 1]?.focus();
    }
  }

  function handlePaste(event, index) {
    event.preventDefault();

    const value =
      event.clipboardData.getData("text");

    fillDigits(value, index);
  }

  return (
    <div
      className="otp"
      role="group"
      aria-label="Six-digit verification code"
    >
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(element) => {
            inputs.current[index] = element;
          }}
          className="otp__box"
          type="text"
          inputMode="numeric"
          autoComplete={
            index === 0 ? "one-time-code" : "off"
          }
          aria-label={`Digit ${index + 1} of 6`}
          value={digit}
          disabled={disabled}
          onChange={(event) =>
            handleChange(event, index)
          }
          onKeyDown={(event) =>
            handleKeyDown(event, index)
          }
          onPaste={(event) =>
            handlePaste(event, index)
          }
          onFocus={(event) =>
            event.target.select()
          }
        />
      ))}
    </div>
  );
}